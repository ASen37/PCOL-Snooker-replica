@echo off
setlocal
title PCOL Replica - SERVER (7777)
cd /d "%~dp0"

rem ============================================================
rem  Server (authoritative physics + rules)
rem  Entry: packages/server/src/main.ts
rem
rem  The skeleton is in place (rooms / protocol codec / LAN discovery)
rem  but M4b (server authority) is NOT wired yet - starting it will not
rem  change anything in the game for now.
rem  The client vite.config.ts already proxies /ws to 7777, so once M4b
rem  lands, standalone and LAN play share one code path.
rem  ASCII-only on purpose - see ????.bat for the reason.
rem ============================================================

if not exist "node_modules" (
  echo [setup] First run detected: installing dependencies ^(pnpm install^)...
  echo.
  call pnpm install
  if errorlevel 1 goto :err
)

echo ============================================================
echo   PCOL replica - SERVER
echo ------------------------------------------------------------
echo   Listens : ws://127.0.0.1:7777
echo   Status  : skeleton only - M4b server authority not wired yet,
echo             so the game will not show any difference.
echo             Append ?connect=1 to the game URL to force a
echo             WebSocket connection attempt.
echo   Stop    : Ctrl+C, or just close this window
echo ============================================================
echo.

call pnpm dev:server
goto :done

:err
echo.
echo [ERROR] dependency install failed - see the output above.
pause
exit /b 1

:done
echo.
echo server stopped.
pause
