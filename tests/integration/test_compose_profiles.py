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


def config(*profiles, overrides=None, env_file=None, compose_files=None):
    env = {key: value for key, value in os.environ.items()
           if not key.startswith(('COMPOSE_', 'POSTGRES_', 'REDIS_', 'MINIO_',
                                  'ELASTICSEARCH_', 'KAFKA_', 'BACKEND_',
                                  'AI_WORKER_', 'EVENT_RELAY_', 'SEARCH_INDEXER_',
                                  'FRONTEND_', 'AI_PROVIDER', 'AI_GOOGLE_API_KEY',
                                  'VITE_API_URL'))}
    env.update(overrides or {})
    files = compose_files or [ROOT / 'docker-compose.yml']
    args = ['docker', 'compose']
    for compose_file in files:
        args += ['-f', str(compose_file)]
    args += ['--env-file', str(env_file or ROOT/'.env.example')]
    for profile in profiles:
        args += ['--profile', profile]
    result = subprocess.run(args+['config', '--format', 'json'], cwd=ROOT, env=env,
                            capture_output=True, text=True, check=True)
    return json.loads(result.stdout)


def demo_config(overrides=None, env_file=None):
    return config(
        overrides=overrides,
        env_file=env_file,
        compose_files=[ROOT / 'docker-compose.yml', ROOT / 'docker-compose.demo.yml'],
    )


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
        # Only the one-shot seed commands need these credentials.
        seed = {'SEED_ADMIN_USERNAME', 'SEED_ADMIN_EMAIL', 'SEED_ADMIN_PASSWORD', 'DEMO_SEED_PASSWORD'}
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

    def test_demo_overlay_enables_all_services_without_profile_flags(self):
        services = demo_config()['services']
        expected = FULL | {'backend', 'frontend'}
        self.assertEqual(set(services), expected)
        for name, svc in services.items():
            self.assertFalse(svc.get('profiles'), f'{name} should not require --profile in demo')

    def test_demo_frontend_uses_production_nginx_without_bind_mounts(self):
        dev_frontend = config('app')['services']['frontend']
        self.assertEqual(dev_frontend['build']['target'], 'dev')

        demo_frontend = demo_config()['services']['frontend']
        self.assertEqual(demo_frontend['build']['target'], 'production')
        self.assertEqual(demo_frontend['build']['args']['VITE_API_URL'], 'http://localhost:8000')
        self.assertFalse(demo_frontend.get('volumes'))
        self.assertEqual(demo_frontend['restart'], 'unless-stopped')
        self.assertFalse(demo_frontend['healthcheck'].get('disable'))
        self.assertEqual(int(demo_frontend['mem_limit']), 128 * 1024**2)

        custom = demo_config(overrides={'VITE_API_URL': 'https://demo.example.com'})['services']['frontend']
        self.assertEqual(custom['build']['args']['VITE_API_URL'], 'https://demo.example.com')

    def test_demo_nginx_configs_enforce_security_headers_and_caching(self):
        headers_conf = (ROOT / 'frontend' / 'nginx' / 'security-headers.conf').read_text(encoding='utf-8')
        for header in (
            'X-Content-Type-Options',
            'X-Frame-Options',
            'Referrer-Policy',
            'Permissions-Policy',
            'Content-Security-Policy',
        ):
            self.assertIn(header, headers_conf)
            self.assertIn('always;', headers_conf)

        default_conf = (ROOT / 'frontend' / 'nginx' / 'default.conf').read_text(encoding='utf-8')
        self.assertIn('server_tokens off;', default_conf)
        self.assertIn('try_files $uri $uri/ /index.html;', default_conf)
        self.assertIn('max-age=31536000, immutable', default_conf)
        self.assertIn('no-cache', default_conf)
        # Included at server level AND inside /assets/ and = /index.html (nginx add_header inheritance).
        self.assertEqual(default_conf.count('include /etc/nginx/snippets/security-headers.conf;'), 3)

    def test_demo_backend_and_workers_run_production_without_reload_or_mounts(self):
        services = demo_config()['services']
        self.assertEqual(
            services['backend']['command'],
            ['uvicorn', 'app.main:app', '--host', '0.0.0.0', '--port', '8000'],
        )
        self.assertNotIn('--reload', services['backend']['command'])
        for name in ('migrator', 'backend', 'ai-worker', 'event-relay', 'search-indexer'):
            self.assertEqual(services[name]['build']['args']['INSTALL_DEV'], 'false')
            self.assertFalse(services[name].get('volumes'), f'{name} must not bind-mount host code in demo')

    def test_demo_memory_limits_and_healthchecks_fit_16gb_laptop(self):
        services = demo_config()['services']
        one_shot = {'minio-init', 'kafka-init', 'migrator'}
        long_running = set(services) - one_shot
        self.assertEqual(len(long_running), 10)

        for name in one_shot:
            self.assertEqual(services[name]['restart'], 'no')
            self.assertGreater(int(services[name]['mem_limit']), 0)

        total_bytes = 0
        for name in long_running:
            svc = services[name]
            self.assertEqual(svc['restart'], 'unless-stopped', name)
            hc = svc.get('healthcheck') or {}
            self.assertFalse(hc.get('disable'), name)
            self.assertGreater(hc.get('retries', 0), 0, name)
            limit = int(svc['mem_limit'])
            self.assertGreater(limit, 0, name)
            total_bytes += limit

        # Combined limits across the 10 long-running demo services stay <= 4.75 GiB (< 6 GiB Docker budget).
        self.assertLessEqual(total_bytes, int(4.75 * 1024**3))

    def test_demo_ai_provider_defaults_to_mock_and_respects_env_override(self):
        default_services = demo_config()['services']
        self.assertEqual(default_services['backend']['environment']['AI_PROVIDER'], 'mock')
        self.assertEqual(default_services['ai-worker']['environment']['AI_PROVIDER'], 'mock')

        custom_services = demo_config(
            overrides={'AI_PROVIDER': 'google', 'AI_GOOGLE_API_KEY': 'test-google-key'}
        )['services']
        for name in ('backend', 'ai-worker'):
            self.assertEqual(custom_services[name]['environment']['AI_PROVIDER'], 'google')
            self.assertEqual(custom_services[name]['environment']['AI_GOOGLE_API_KEY'], 'test-google-key')


if __name__ == '__main__':
    unittest.main()
