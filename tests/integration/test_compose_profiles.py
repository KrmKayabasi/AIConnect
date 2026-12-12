"""Validate the resolved Compose contract with stdlib unittest and Compose v2.

No Docker daemon, images, .env, network or Python packages are needed.
Run: python -m unittest discover -s tests/integration -p test_compose_profiles.py -v
"""

import json
import os
import shutil
import subprocess
import tempfile
import unittest
from pathlib import Path


ROOT = Path(__file__).resolve().parents[2]
CORE = {'postgres', 'redis', 'minio', 'minio-init'}
FULL = CORE | {'elasticsearch', 'kafka', 'kafka-init', 'migrator', 'ai-worker', 'event-relay',
               'search-indexer'}


def config(*profiles, overrides=None, env_file=None):
    env = {key: value for key, value in os.environ.items()
           if not key.startswith(('COMPOSE_', 'POSTGRES_', 'REDIS_', 'MINIO_',
                                  'ELASTICSEARCH_', 'KAFKA_'))}
    env.update(overrides or {})
    args = ['docker', 'compose', '-f', str(ROOT/'docker-compose.yml'),
            '--env-file', str(env_file or ROOT/'.env.example')]
    for profile in profiles:
        args += ['--profile', profile]
    result = subprocess.run(args+['config', '--format', 'json'], cwd=ROOT, env=env,
                            capture_output=True, text=True, check=True)
    return json.loads(result.stdout)


@unittest.skipUnless(shutil.which('docker'), 'Docker Compose v2 is required')
class ComposeProfiles(unittest.TestCase):
    def test_default_starts_only_core_and_one_shot_helper(self):
        services = config()['services']
        self.assertEqual(set(services), CORE)
        self.assertEqual(services['minio-init']['restart'], 'no')
        self.assertTrue(all(services[name].get('healthcheck')
                            for name in CORE-{'minio-init'}))

    def test_full_adds_expected_services_including_kafka_init_and_ai_worker(self):
        services = config('full')['services']
        self.assertEqual(set(services), FULL)
        for name in ('elasticsearch', 'kafka', 'ai-worker', 'event-relay', 'search-indexer'):
            self.assertEqual(services[name]['profiles'], ['full'])
            self.assertEqual(services[name]['restart'], 'unless-stopped')
            self.assertGreater(services[name]['healthcheck']['retries'], 0)
        self.assertEqual(services['kafka-init']['restart'], 'no')
        self.assertIn('--partitions 3', services['kafka-init']['entrypoint'][-1])
        self.assertIn('--replication-factor 1', services['kafka-init']['entrypoint'][-1])
        self.assertIn('content.events', services['kafka-init']['entrypoint'][-1])
        self.assertEqual(services['ai-worker']['command'], ['python', '-m', 'app.modules.ai_assistant.worker'])
        self.assertEqual(services['event-relay']['command'], ['python', '-m', 'app.core.outbox_relay'])
        self.assertEqual(services['search-indexer']['command'],
                         ['python', '-m', 'app.modules.search.indexer'])
        self.assertEqual(services['search-indexer']['depends_on']['elasticsearch']['condition'],
                         'service_healthy')
        self.assertIn('SEARCH_INDEXER_HEARTBEAT_PATH', services['search-indexer']['healthcheck']['test'][-1])
        for worker in ('ai-worker', 'event-relay', 'search-indexer'):
            self.assertEqual(
                services[worker]['depends_on']['kafka-init']['condition'],
                'service_completed_successfully',
            )
            self.assertEqual(
                services[worker]['depends_on']['migrator']['condition'],
                'service_completed_successfully',
            )
            self.assertEqual(
                services[worker]['depends_on']['postgres']['condition'],
                'service_healthy',
            )
        self.assertEqual(len([s for s in services.values() if s.get('healthcheck') and not s['healthcheck'].get('disable')]), 8)

    def test_app_is_independently_opt_in(self):
        app = CORE | {'migrator', 'backend', 'frontend'}
        self.assertEqual(set(config('app')['services']), app)
        self.assertEqual(set(config('full', 'app')['services']), FULL | {'backend', 'frontend'})

    def test_migrator_runs_once_before_the_backend(self):
        services = config('app')['services']
        self.assertEqual(services['migrator']['restart'], 'no')
        self.assertEqual(services['migrator']['command'], ['alembic', 'upgrade', 'head'])
        self.assertTrue(services['migrator']['healthcheck']['disable'])
        self.assertEqual(
            services['backend']['depends_on']['migrator']['condition'],
            'service_completed_successfully',
        )
        # Same settings as the backend, plus the seed administrator that `make seed`
        # reads in this container (and that the backend never needs).
        seed = {'SEED_ADMIN_USERNAME', 'SEED_ADMIN_EMAIL', 'SEED_ADMIN_PASSWORD'}
        migrator_env = services['migrator']['environment']
        backend_env = services['backend']['environment']
        self.assertEqual(set(migrator_env) - set(backend_env), seed)
        self.assertFalse(seed & set(backend_env))
        self.assertEqual(
            {k: v for k, v in migrator_env.items() if k not in seed}, backend_env
        )

    def test_local_full_services_have_memory_headroom_and_persistent_data(self):
        services = config('full')['services']
        for name in ('elasticsearch', 'kafka'):
            self.assertEqual(int(services[name]['mem_limit']), 1024**3)
            self.assertEqual(services[name]['ports'][0]['host_ip'], '127.0.0.1')
            self.assertTrue(any(v['type'] == 'volume' for v in services[name]['volumes']))
        self.assertEqual(
            services['elasticsearch']['environment']['ES_JAVA_OPTS'], '-Xms512m -Xmx512m'
        )
        self.assertEqual(
            services['kafka']['environment']['KAFKA_HEAP_OPTS'], '-Xms512m -Xmx512m'
        )

    def test_elasticsearch_rejects_red_and_disables_local_security(self):
        es = config('full')['services']['elasticsearch']
        self.assertEqual(es['environment']['discovery.type'], 'single-node')
        self.assertEqual(es['environment']['xpack.security.enabled'], 'false')
        self.assertEqual(es['environment']['xpack.ml.enabled'], 'false')
        self.assertIn('wait_for_status=yellow', es['healthcheck']['test'][1])
        self.assertIn('(green|yellow)', es['healthcheck']['test'][1])

    def test_kafka_supports_host_and_container_clients_without_zookeeper(self):
        services = config('full')['services']
        self.assertNotIn('zookeeper', services)
        kafka = services['kafka']
        env = kafka['environment']
        self.assertEqual(env['KAFKA_PROCESS_ROLES'], 'broker,controller')
        self.assertEqual(env['KAFKA_CONTROLLER_QUORUM_VOTERS'], '1@kafka:9093')
        self.assertEqual(
            env['KAFKA_ADVERTISED_LISTENERS'], 'INTERNAL://kafka:9092,EXTERNAL://localhost:9092'
        )
        self.assertEqual(kafka['ports'][0]['target'], 19092)
        for name in ('KAFKA_OFFSETS_TOPIC_REPLICATION_FACTOR',
                     'KAFKA_TRANSACTION_STATE_LOG_REPLICATION_FACTOR',
                     'KAFKA_TRANSACTION_STATE_LOG_MIN_ISR'):
            self.assertEqual(env[name], '1')
        self.assertIn('kafka-topics.sh', kafka['healthcheck']['test'][1])

    def test_host_port_override_updates_kafka_metadata_address(self):
        services = config(
            'full', overrides={'KAFKA_PORT': '29092', 'ELASTICSEARCH_PORT': '29200'}
        )['services']
        self.assertEqual(services['kafka']['ports'][0]['published'], '29092')
        self.assertIn(
            'EXTERNAL://localhost:29092',
            services['kafka']['environment']['KAFKA_ADVERTISED_LISTENERS'],
        )
        self.assertEqual(services['elasticsearch']['ports'][0]['published'], '29200')

    def test_existing_core_env_needs_no_new_variables(self):
        # Members with a pre-existing .env can still start core and full.
        lines = (ROOT/'.env.example').read_text().splitlines()
        core_env = '\n'.join(line for line in lines
                             if not line.startswith(('KAFKA_', 'ELASTICSEARCH_')))+'\n'
        with tempfile.TemporaryDirectory(prefix='aiconnect-compose-') as tmp:
            env_file = Path(tmp)/'.env'
            env_file.write_text(core_env)
            self.assertEqual(set(config(env_file=env_file)['services']), CORE)
            self.assertEqual(set(config('full', env_file=env_file)['services']), FULL)


if __name__ == '__main__':
    unittest.main()
