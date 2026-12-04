#!/usr/bin/env python3
"""PreToolUse (Bash): Claude may commit, push, open and merge PRs,
but never force-push and never push directly to main/master (go through a PR)."""
import json
import re
import shlex
import sys

PROTECTED_BRANCHES = {"main", "master"}
FORCE_FLAGS = {"-f", "--force", "--force-with-lease", "--force-if-includes", "--mirror", "--delete", "-d"}
# git global options that take a value as the next argument
OPTS_WITH_VALUE = {"-C", "-c", "--git-dir", "--work-tree", "--namespace", "--exec-path"}

data = json.load(sys.stdin)
command = data.get("tool_input", {}).get("command", "")


def git_invocations(cmd):
    """Yield (subcommand, args) for every git call, across `&&`, `;`, pipes, etc."""
    for segment in re.split(r"&&|\|\||;|\||\n|\$\(|`", cmd):
        try:
            tokens = shlex.split(segment)
        except ValueError:
            tokens = segment.split()
        for i, tok in enumerate(tokens):
            if tok.rsplit("/", 1)[-1] != "git":
                continue
            j = i + 1
            while j < len(tokens) and tokens[j].startswith("-"):
                j += 2 if tokens[j] in OPTS_WITH_VALUE else 1
            if j < len(tokens):
                yield tokens[j], tokens[j + 1:]


def block(reason):
    print(f"BLOCKED: {reason}", file=sys.stderr)
    sys.exit(2)


for sub, args in git_invocations(command):
    if sub != "push":
        continue
    flags = {a.split("=", 1)[0] for a in args if a.startswith("-")}
    if flags & FORCE_FLAGS or any(a.startswith("+") for a in args):
        block("force-pushing or deleting remote refs is not allowed. Ask the user to do it.")
    positional = [a for a in args if not a.startswith("-")]
    for refspec in positional[1:]:  # first positional is the remote
        target = refspec.split(":")[-1].removeprefix("refs/heads/")
        if target in PROTECTED_BRANCHES:
            block(f"do not push directly to `{target}`. Push a feature branch and open a PR.")
sys.exit(0)
