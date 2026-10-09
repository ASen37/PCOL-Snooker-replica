@echo off
setlocal
title PCOL Replica - TESTS
cd /d "%~dp0"

rem ============================================================
rem  Tests and static checks. No browser needed, no dev server needed.
rem  Baseline: 26 test files / 511 tests.
rem  ASCII-only on purpose - see ????.bat for the reason.
rem ============================================================

if not exist "node_modules" (
  echo [setup] First run detected: installing dependencies ^(pnpm install^)...
  echo.
  call pnpm install
  if errorlevel 1 goto :err
)

echo ============================================================
echo   PCOL replica - TESTS AND CHECKS
echo ------------------------------------------------------------
echo   1/3  typecheck  ^(tsc -b^)
echo   2/3  lint       ^(eslint^)
echo   3/3  unit tests ^(vitest, about 511^)
echo.
echo   This is how the physics core and the rules engine are
echo   verified, with no rendering involved:
echo     - determinism: identical state + identical shot, bit-for-bit
echo     - potted vs. off-table classification
echo     - rule adjudication ^(fouls / ball-on / clearing colours^)
echo.
echo   Render self-check is a separate tool and needs the dev server:
echo     uv run python tools/smoke_render.py
echo ============================================================
echo.

echo --- 1/3 typecheck ------------------------------------------
call pnpm typecheck
if errorlevel 1 goto :err

echo.
echo --- 2/3 lint -----------------------------------------------
call pnpm lint
if errorlevel 1 goto :err

echo.
echo --- 3/3 unit tests -----------------------------------------
call pnpm test
if errorlevel 1 goto :err

echo.
echo ============================================================
echo   ALL CHECKS PASSED
echo ============================================================
pause
exit /b 0

:err
echo.
echo ============================================================
echo   SOME CHECK FAILED - scroll up for the output
echo ============================================================
pause
exit /b 1
