"""App-owned assertion runner. Read-only checks, not an OS security sandbox."""
import ast
import json
import os
import pathlib
import sys
import traceback

source_path = pathlib.Path(sys.argv[1])
source = source_path.read_text(encoding="utf-8")
report = open("validation.json", "w", encoding="utf-8")
passed = failed = violations = 0

def check_passed():
    global passed
    passed += 1

def check_failed(message=None):
    global failed
    failed += 1
    raise AssertionError(message)

class Assertions(ast.NodeTransformer):
    def visit_Assert(self, node):
        # Test once, in its original scope; evaluate the message only on failure.
        replacement = ast.If(
            test=ast.UnaryOp(op=ast.Not(), operand=node.test),
            body=[ast.Expr(ast.Call(func=ast.Name(id="__defrag_fail", ctx=ast.Load()), args=[node.msg or ast.Constant(value=None)], keywords=[]))],
            orelse=[ast.Expr(ast.Call(func=ast.Name(id="__defrag_pass", ctx=ast.Load()), args=[], keywords=[]))],
        )
        return ast.copy_location(replacement, node)

def readonly(event, args):
    global violations
    forbidden = event in {
        "os.remove", "os.rename", "os.rmdir", "os.mkdir", "os.link", "os.symlink",
        "os.chmod", "os.chown", "os.truncate", "os.utime", "os.system", "os.exec",
        "os.spawn", "os.startfile", "subprocess.Popen", "shutil.copyfile", "shutil.rmtree",
    } or event.startswith(("socket.", "ctypes."))
    if event == "open":
        mode = args[1] if len(args) > 1 else None
        flags = args[2] if len(args) > 2 else 0
        forbidden = (isinstance(mode, str) and any(c in mode for c in "wax+")) or (
            isinstance(flags, int) and bool(flags & (os.O_WRONLY | os.O_RDWR | os.O_CREAT | os.O_TRUNC | os.O_APPEND))
        )
    if forbidden:
        violations += 1
        raise PermissionError("Validation checks cannot modify files, start processes or access networks. Read the existing artifact and assert its postconditions; repair work in a work action.")

error = None
try:
    tree = ast.fix_missing_locations(Assertions().visit(ast.parse(source, str(source_path))))
    sys.addaudithook(readonly)
    scope = {"__name__": "__main__", "__file__": str(source_path), "__defrag_pass": check_passed, "__defrag_fail": check_failed}
    exec(compile(tree, str(source_path), "exec"), scope)
except BaseException as exc:
    error = f"{type(exc).__name__}: {str(exc)[:1000]}"
    traceback.print_exception(type(exc), exc, exc.__traceback__)

if not passed and not error:
    error = "No assertions executed. A validation must read/recompute the actual result and execute assert statements."
if failed and not error:
    error = "An assertion failed, even though the check caught its exception."
if violations and not error:
    error = "The check attempted a forbidden side effect."
report.seek(0)
json.dump({"passed": passed, "failed": failed, "violations": violations, "error": error}, report)
report.close()
if error:
    print(error, file=sys.stderr)
    sys.exit(1)
