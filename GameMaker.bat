@echo off
rem GameMaker, by double-click.
rem
rem The same thing as `npm start` in this folder: it opens the form that writes
rem a new game project. A .bat is what somebody on Windows looks for in a
rem folder they have just cloned, so this is the one at the top of it.
rem
rem Arguments pass straight through, so from a terminal `GameMaker.bat --local`
rem and `GameMaker.bat --help` are `npm start -- --local` and `-- --help`.
rem
rem With no arguments it first gets the clone ready, running `npm install` and
rem `npm run build:npm` when they are needed, so that the form can make any
rem project. With arguments it runs nothing but what was typed.
rem
rem Everything here besides the line that starts Node is for the person who
rem double-clicked: a window that closes the moment something is wrong tells
rem them nothing, so with no arguments it waits for a key before it goes.
rem With arguments it never waits, because whoever typed them is in a terminal
rem and a script that calls this must not hang on a key nobody will press.

setlocal

rem pushd and not cd: it also works when the clone is on another drive or on
rem a network share.
pushd "%~dp0"

where node >nul 2>nul
if errorlevel 1 goto no_node

rem The one check Node cannot make for itself: an older Node fails inside the
rem first import, with an error that does not mention its version. `call`,
rem because where a version manager has made `node` a script, running it
rem without `call` would end this file right here and close the window.
call node -e "const [major, minor] = process.versions.node.split('.').map(Number); process.exit(major > 22 || (major === 22 && minor >= 13) ? 0 : 1)"
if errorlevel 1 goto old_node

if not "%~1"=="" goto with_arguments

rem A game made from this clone links the packages in this folder, and three
rem of them have to be installed and built here first. GameMaker refuses a
rem project that needs one unbuilt, and a person who double-clicked a file
rem should not be sent to a terminal for two commands. This runs them, only
rem when they are needed. Its result is not checked: a game that uses arcade
rem alone needs none of it, so GameMaker opens whatever happened here, and
rem says what is missing if a project needs it.
call node scripts\setup-clone.mjs
echo.

echo GameMaker is starting. It opens in your browser.
echo Keep this window open while you use it. Closing it stops GameMaker.
echo.
call node scripts\create-game.mjs
goto ran

rem Typed arguments go to Node exactly as typed. No `call` here, which would
rem double every caret in them. And on a line of its own, not inside a
rem bracketed block, because a bracket in a project's name would end the block.
:with_arguments
node scripts\create-game.mjs %*

:ran
set "GAMEMAKER_EXIT=%errorlevel%"
if not "%GAMEMAKER_EXIT%"=="0" goto failed
popd
exit /b 0

:no_node
echo GameMaker needs Node.js 22.13 or newer, and none was found on this machine.
echo.
echo Install it from https://nodejs.org/ and run this file again.
set "GAMEMAKER_EXIT=1"
goto hold

:old_node
echo GameMaker needs Node.js 22.13 or newer. This machine has:
call node --version
echo.
echo Install a newer one from https://nodejs.org/ and run this file again.
set "GAMEMAKER_EXIT=1"
goto hold

:failed
if "%~1"=="" (
  echo.
  echo GameMaker stopped before it finished. The lines above say why.
)
goto hold

:hold
popd
if "%~1"=="" (
  echo.
  pause
)
exit /b %GAMEMAKER_EXIT%
