@echo off
setlocal
title PCOL Replica - GAME VIEW (5173)
cd /d "%~dp0"

rem ============================================================
rem  Game view (client dev server)
rem  Entry: packages/client/index.html -> src/main.ts -> view/gview.ts
rem
rem  NOTE: every launcher .bat here is intentionally ASCII-only.
rem  cmd.exe decodes the whole batch file with the code page active at
rem  PARSE time, so non-ASCII text risks garbling or even breaking the
rem  parse (a half-decoded line can be executed as a command).
rem  Chinese notes: see "????.md" in this folder.
rem ============================================================

if not exist "node_modules" (
  echo [setup] First run detected: installing dependencies ^(pnpm install^)...
  echo.
  call pnpm install
  if errorlevel 1 goto :err
)

echo ============================================================
echo   PCOL replica - GAME VIEW  ^(client dev server^)
echo ------------------------------------------------------------
echo   URL      : http://127.0.0.1:5173
echo   Shows    : table / cloth / frame / balls / cue / ball shadows
echo   Controls : drag to orbit, wheel to zoom
echo   Not yet  : aiming / shooting / walking  ^(M4a in progress^)
echo   Stop     : Ctrl+C, or just close this window
echo ============================================================
echo.

call pnpm dev
goto :done

:err
echo.
echo [ERROR] dependency install failed - see the output above.
pause
exit /b 1

:done
echo.
echo dev server stopped.
pause
