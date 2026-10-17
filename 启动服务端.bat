@echo off
setlocal
title PCOL Replica - SERVER (7777)
cd /d "%~dp0"

rem ============================================================
rem  Server (static hosting + rooms / seats)
rem  Entry: packages/server/src/main.ts
rem
rem  T1-T6 are done (docs/17, docs/18, docs/19):
rem    - HTTP serves packages/client/dist on the SAME port 7777,
rem      so a second machine just opens http://<this-lan-ip>:7777/
rem    - WebSocket room session: JOIN / WELCOME / ROOM_STATE,
rem      heartbeat kick, seat recycling on disconnect.
rem    - Authoritative physics: a SHOT is simulated HERE to rest,
rem      judged, and broadcast as a keyframe trace (~219 KiB/shot).
rem    - The client PLAYS that trace and sends shots as messages,
rem      so both machines see the same shot.
rem  NOT done yet:
rem    - placing the cue ball when it is in hand (T7, auto-respawned
rem      to the D spot for now), reconnect, spectate, AI.
rem  ASCII-only on purpose - see the note in the README.md.
rem ============================================================

if not exist "node_modules" (
  echo [setup] First run detected: installing dependencies ^(pnpm install^)...
  echo.
  call pnpm install
  if errorlevel 1 goto :err
)

rem ============================================================
rem  ALWAYS rebuild before serving.
rem
rem  Why (this actually burned us in 2026-11): the page is served from
rem  packages/client/dist, and an old dist silently hides EVERY
rem  client-side fix. We had a round where the fix was in source, the
rem  tests were green, and the player still saw the old bug - because
rem  the build step had been skipped. Rebuilding takes ~15 s; guessing
rem  "is my dist stale?" costs an hour.
rem ============================================================
echo [setup] Building client + server ^(pnpm build^)...
echo.
call pnpm build
if errorlevel 1 goto :err
echo.

echo ============================================================
echo   PCOL replica - SERVER
echo ------------------------------------------------------------
echo   Page    : http://127.0.0.1:7777   (LAN uses the same port)
echo   Socket  : ws://127.0.0.1:7777/ws
echo   Status  : page hosting + rooms/seats + authoritative physics.
echo             A SHOT is simulated on this process, judged, and
echo             broadcast as a keyframe trace; clients play it back.
echo             Two machines can play a frame together.
echo   Not yet : cue-ball placement when in hand (T7), reconnect,
echo             spectate, AI.
echo   Stop    : Ctrl+C, or just close this window
echo ============================================================
echo.

call pnpm dev:server
goto :done

:err
echo.
echo [ERROR] setup failed - see the output above.
pause
exit /b 1

:done
echo.
echo server stopped.
pause
