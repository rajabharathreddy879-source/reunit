$ErrorActionPreference = "Stop"
$python = "python"
if (-not (Get-Command python -ErrorAction SilentlyContinue)) {
    $python = "C:\Users\rajab\AppData\Local\Programs\Python\Python314\python.exe"
}
& $python -m uvicorn backend.main:app --reload --port 8000
