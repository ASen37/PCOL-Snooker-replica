@echo off
setlocal
title PCOL Replica - PARAMS EDITOR (5174)
cd /d "%~dp0"

rem ============================================================
rem  Physics params editor (standalone local tool)
rem  Config : packages/client/vite.params.config.ts  (root -> tools/)
rem  Page   : tools/params-editor.html
rem  It never enters the game URL nor the game build output.
rem  ASCII-only on purpose - see ????.bat for the reason.
rem ============================================================

if not exist "node_modules" (
  echo [setup] First run detected: installing dependencies ^(pnpm install^)...
  echo.
  call pnpm install
  if errorlevel 1 goto :err
)

echo ============================================================
echo   PCOL replica - PARAMS EDITOR
echo ------------------------------------------------------------
echo   URL   : http://127.0.0.1:5174/params-editor.html
echo           ^(the browser opens automatically^)
echo   Edits : packages/sim-core/src/params.ts
echo           gravity / restitution / ball / friction / solver /
echo           ccd / shot / predictor / sleep
echo   Stop  : Ctrl+C, or just close this window
echo ============================================================
echo.

call pnpm dev:params
goto :done

:err
echo.
echo [ERROR] dependency install failed - see the output above.
pause
exit /b 1

:done
echo.
echo params editor stopped.
pause
