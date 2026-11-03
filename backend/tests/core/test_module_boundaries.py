"""AST import scanner enforcing strict module and layer boundaries in app/modules."""

import ast
from pathlib import Path

MODULES_DIR = Path(__file__).resolve().parents[2] / "app" / "modules"

FORBIDDEN_CROSS_MODULE_TARGETS = frozenset({"models", "repository", "router"})


def _resolve_relative_module(
    current_package_parts: list[str],
    level: int,
    module: str | None,
) -> str | None:
    if level > len(current_package_parts):
        return None
    anchor = current_package_parts[: len(current_package_parts) - level + 1]
    if module:
        anchor.extend(module.split("."))
    return ".".join(anchor)


def _attribute_chain(node: ast.Attribute) -> list[str] | None:
    parts: list[str] = [node.attr]
    current: ast.expr = node.value
    while isinstance(current, ast.Attribute):
        parts.append(current.attr)
        current = current.value
    if isinstance(current, ast.Name):
        parts.append(current.id)
        parts.reverse()
        return parts
    return None


def _extract_import_module_package(node: ast.Call) -> str | None:
    if (
        len(node.args) >= 2
        and isinstance(node.args[1], ast.Constant)
        and isinstance(node.args[1].value, str)
    ):
        return node.args[1].value
    for kw in node.keywords:
        if (
            kw.arg == "package"
            and isinstance(kw.value, ast.Constant)
            and isinstance(kw.value.value, str)
        ):
            return kw.value.value
    return None


def _extract_imported_targets(
    tree: ast.AST,
    current_package_parts: list[str],
) -> list[tuple[int, str]]:
    """Return (lineno, fully_qualified_target) for static, dynamic, and attribute imports."""
    targets: list[tuple[int, str]] = []
    module_aliases: dict[str, str] = {}

    for node in ast.walk(tree):
        if isinstance(node, ast.Import):
            for alias in node.names:
                targets.append((node.lineno, alias.name))
                bound_name = alias.asname or alias.name.split(".")[0]
                target_pkg = alias.name if alias.asname else alias.name.split(".")[0]
                module_aliases[bound_name] = target_pkg
        elif isinstance(node, ast.ImportFrom):
            if node.level > 0:
                base = _resolve_relative_module(current_package_parts, node.level, node.module)
                if base is None:
                    continue
            else:
                base = node.module or ""

            if base:
                targets.append((node.lineno, base))
                for alias in node.names:
                    if alias.name != "*":
                        full_target = f"{base}.{alias.name}"
                        targets.append((node.lineno, full_target))
                        module_aliases[alias.asname or alias.name] = full_target
            else:
                for alias in node.names:
                    targets.append((node.lineno, alias.name))
                    if alias.name != "*":
                        module_aliases[alias.asname or alias.name] = alias.name
        elif isinstance(node, ast.Call):
            func_name: str | None = None
            if isinstance(node.func, ast.Name):
                func_name = node.func.id
            elif isinstance(node.func, ast.Attribute):
                func_name = node.func.attr
            if (
                func_name in {"import_module", "__import__"}
                and node.args
                and isinstance(node.args[0], ast.Constant)
                and isinstance(node.args[0].value, str)
            ):
                raw_target = node.args[0].value
                if raw_target.startswith("."):
                    leading_dots = len(raw_target) - len(raw_target.lstrip("."))
                    remainder = raw_target[leading_dots:] or None
                    explicit_pkg = _extract_import_module_package(node)
                    anchor_parts = (
                        explicit_pkg.split(".") if explicit_pkg else current_package_parts
                    )
                    resolved = _resolve_relative_module(
                        anchor_parts,
                        leading_dots,
                        remainder,
                    )
                    if resolved:
                        targets.append((node.lineno, resolved))
                else:
                    targets.append((node.lineno, raw_target))

    for node in ast.walk(tree):
        if isinstance(node, ast.Attribute):
            chain = _attribute_chain(node)
            if not chain:
                continue
            if chain[0] in module_aliases:
                expanded = [*module_aliases[chain[0]].split("."), *chain[1:]]
                targets.append((node.lineno, ".".join(expanded)))
            elif len(chain) >= 4 and chain[0] == "app" and chain[1] == "modules":
                targets.append((node.lineno, ".".join(chain)))
        elif (
            isinstance(node, ast.Call)
            and isinstance(node.func, ast.Name)
            and node.func.id == "getattr"
            and len(node.args) >= 2
            and isinstance(node.args[0], ast.Name)
            and node.args[0].id in module_aliases
            and isinstance(node.args[1], ast.Constant)
            and isinstance(node.args[1].value, str)
        ):
            base_alias = module_aliases[node.args[0].id]
            targets.append((node.lineno, f"{base_alias}.{node.args[1].value}"))

    return targets


def find_module_boundary_violations(modules_dir: Path = MODULES_DIR) -> list[str]:
    """Scan all module packages under modules_dir and report any boundary violations."""
    violations: list[str] = []

    for py_file in sorted(modules_dir.rglob("*.py")):
        rel_parts = py_file.relative_to(modules_dir).parts
        if len(rel_parts) < 2:
            # Top-level app/modules/__init__.py is the central registry itself.
            continue

        source_module = rel_parts[0]
        if source_module.startswith("__"):
            continue

        pkg_rel_parts = list(rel_parts[:-1])
        current_package_parts = ["app", "modules", *pkg_rel_parts]

        source_text = py_file.read_text(encoding="utf-8")
        tree = ast.parse(source_text, filename=str(py_file))

        # Layer check: feature module router.py must not import its own models or repository
        is_router_file = rel_parts[-1] == "router.py" and source_module != "health"

        seen_in_file: set[tuple[int, str, str]] = set()
        for lineno, target in _extract_imported_targets(tree, current_package_parts):
            parts = target.split(".")
            if len(parts) < 3 or parts[0] != "app" or parts[1] != "modules":
                continue

            target_module = parts[2]
            target_subpath = parts[3] if len(parts) >= 4 else None
            if target_subpath is None:
                continue

            dedupe_key = (lineno, target_module, target_subpath)
            if dedupe_key in seen_in_file:
                continue

            if target_module != source_module:
                if target_subpath in FORBIDDEN_CROSS_MODULE_TARGETS:
                    seen_in_file.add(dedupe_key)
                    violations.append(
                        f"{py_file}:{lineno}: module '{source_module}' illegally imports "
                        f"'{target_module}.{target_subpath}' ('{target}'). "
                        "Cross-module imports may only access 'service' and 'schemas'."
                    )
            elif is_router_file and target_subpath in {"models", "repository"}:
                seen_in_file.add(dedupe_key)
                violations.append(
                    f"{py_file}:{lineno}: router in '{source_module}' illegally imports "
                    f"'{target_module}.{target_subpath}' ('{target}'). "
                    "Routers must delegate through 'service'."
                )

    return violations


def test_app_modules_respect_all_boundary_and_layer_rules() -> None:
    """All modules in backend/app/modules must have zero cross-module or layer violations."""
    violations = find_module_boundary_violations(MODULES_DIR)
    assert violations == [], "Module boundary violations found:\n" + "\n".join(violations)


def test_boundary_scanner_catches_forbidden_imports_and_allows_public_api(
    tmp_path: Path,
) -> None:
    """Verify the AST scanner catches static, relative, dynamic, and attribute violations."""
    fake_modules = tmp_path / "modules"
    account_dir = fake_modules / "account"
    post_dir = fake_modules / "post"
    account_dir.mkdir(parents=True)
    post_dir.mkdir(parents=True)

    (account_dir / "__init__.py").write_text(
        "from . import schemas, service\n",
        encoding="utf-8",
    )
    (account_dir / "models.py").write_text("class User: ...\n", encoding="utf-8")
    (account_dir / "repository.py").write_text("def find_user(): ...\n", encoding="utf-8")
    (account_dir / "router.py").write_text("router = object()\n", encoding="utf-8")
    (account_dir / "service.py").write_text("def get_user(): ...\n", encoding="utf-8")
    (account_dir / "schemas.py").write_text("class UserOut: ...\n", encoding="utf-8")

    # Permitted cross-module imports (service & schemas) + permitted intra-module imports
    (post_dir / "models.py").write_text("class Post: ...\n", encoding="utf-8")
    (post_dir / "repository.py").write_text(
        "from .models import Post\n",
        encoding="utf-8",
    )
    (post_dir / "service.py").write_text(
        "from app.modules import account\n"
        "from app.modules.account import schemas, service\n"
        "from app.modules.account.service import get_user\n"
        "from . import models, repository\n"
        "_u = account.service.get_user\n",
        encoding="utf-8",
    )
    (post_dir / "router.py").write_text(
        "from . import schemas, service\n",
        encoding="utf-8",
    )

    assert find_module_boundary_violations(fake_modules) == []

    # Inject forbidden cross-module (absolute, relative, dynamic, attribute) and router imports
    (post_dir / "bad_abs.py").write_text(
        "from app.modules.account.models import User\n"
        "from app.modules.account import repository\n"
        "import app.modules.account.router\n",
        encoding="utf-8",
    )
    (post_dir / "bad_rel.py").write_text(
        "from ..account.models import User\n" "from ..account import router\n",
        encoding="utf-8",
    )
    (post_dir / "bad_dyn.py").write_text(
        "import importlib\n"
        'importlib.import_module("app.modules.account.repository")\n'
        'importlib.import_module(".models", "app.modules.account")\n'
        'importlib.import_module(".router", package="app.modules.account")\n',
        encoding="utf-8",
    )
    (post_dir / "bad_attr.py").write_text(
        "from app.modules import account\n"
        "_cls = account.models.User\n"
        '_repo = getattr(account, "repository")\n',
        encoding="utf-8",
    )
    (post_dir / "router.py").write_text(
        "from . import models\n",
        encoding="utf-8",
    )

    detected = find_module_boundary_violations(fake_modules)
    assert len(detected) >= 11
    joined = "\n".join(detected)
    assert "account.models" in joined
    assert "account.repository" in joined
    assert "account.router" in joined
    assert "router in 'post' illegally imports 'post.models'" in joined
