"""Parse only explicitly staged Hjson inputs with lowRISC's DVSim Testplan."""
import json
import re
import sys
import tempfile
from importlib.metadata import version
from pathlib import Path

import hjson
from dvsim.testplan import Testplan


def unique(pairs):
    obj = dict(pairs)
    if len(obj) != len(pairs):
        raise ValueError("duplicate Hjson key")
    return obj


def relative(name):
    if (not isinstance(name, str) or not re.fullmatch(r"[a-zA-Z0-9_./-]+\.hjson", name)
            or any(part in ("", ".", "..") for part in name.split("/"))):
        raise ValueError("expected a relative .hjson path")
    return name


def parse():
    versions = {k: version(k) for k in ("dvsim", "hjson", "tabulate")}
    if versions != {"dvsim": "1.52.0", "hjson": "3.1.0", "tabulate": "0.10.0"}:
        raise ValueError("use the pinned OpenTitan testplan dependencies")
    files = json.load(sys.stdin)
    # Validate every import before DVSim can resolve it. DVSim also supports
    # absolute paths and a cwd fallback, neither of which is permitted here.
    with tempfile.TemporaryDirectory() as directory:
        root = Path(directory)
        paths = {relative(f["path"]) for f in files}
        if len(paths) != len(files):
            raise ValueError("duplicate input")
        graph = {}
        for f in files:
            name = f["path"]
            data = hjson.loads(f["text"], object_pairs_hook=unique)
            imports = data.get("import_testplans", [])
            if not isinstance(imports, list):
                raise ValueError("expected an import list")
            graph[name] = []
            for ref in imports:
                ref = relative(ref)
                resolved = ref if ref in paths else str(Path(name).parent / ref)
                if resolved not in paths:
                    raise ValueError("missing declared import " + ref)
                graph[name].append(resolved)
            dest = root / name
            dest.parent.mkdir(parents=True, exist_ok=True)
            dest.write_text(f["text"], encoding="utf-8")
        entry = files[0]["path"]
        pending, seen = [entry], set()
        while pending:
            node = pending.pop()
            if node in seen:
                raise ValueError("cycle or repeated import")
            seen.add(node)
            pending.extend(graph[node])
        if seen != paths:
            raise ValueError("unused imports")
        plan = Testplan(str(root / entry), root, "")
        points = [dict(name=p.name, desc=p.desc, stage=p.stage, tests=p.tests,
                       tags=p.tags, unmapped=p.not_mapped or not p.tests)
                  for p in plan.testpoints]
        groups = [dict(name=g.name, desc=g.desc) for g in plan.covergroups]
        if not points or len(points) + len(groups) > 512:
            raise ValueError("expected testpoints and at most 512 entries")
        return dict(name=plan.name, versions=versions, testpoints=points, covergroups=groups)


if __name__ == "__main__":
    try:
        # Bound pathological template expansion where POSIX limits are available.
        if sys.platform.startswith("linux"):
            import resource
            resource.setrlimit(resource.RLIMIT_AS, (256 << 20, 256 << 20))
            resource.setrlimit(resource.RLIMIT_CPU, (4, 4))
        print(json.dumps(parse()))
    except Exception as exc:
        sys.exit(str(exc)[:512] or "invalid or oversized testplan")
