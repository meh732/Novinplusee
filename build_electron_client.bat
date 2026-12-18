@echo off
chcp 65001 >nul
title Hesabdari Meh - Build Lightweight Electron Client (No PostgreSQL)
echo ===========================================================================
echo   Hesabdari Meh - Lightweight Electron Client Installer Builder
echo   * Zero PostgreSQL / Zero Server Overhead
echo   * Connects directly to Central Linux or Electron Server (LAN / Domain)
echo ===========================================================================
echo.

where node >nul 2>nul
if %ERRORLEVEL% neq 0 (
    echo [ERROR] Node.js v20+ is required on the build machine.
    pause
    exit /b 1
)

if not exist node_modules (
    echo [1/2] Installing dependencies...
    call npm install
    if %ERRORLEVEL% neq 0 (
        echo [ERROR] npm install failed.
        pause
        exit /b 1
    )
)

echo [2/2] Packaging Lightweight Electron Client (NSIS Setup + Portable EXE)...
call npm run build:electron-client:win
if %ERRORLEVEL% equ 0 (
    echo.
    echo ===========================================================================
    echo   [SUCCESS] Lightweight Electron Client Package is Ready!
    echo   Output folder: release\client\
    echo   - Installer:   Hesabdari-Meh-Client Setup *.exe
    echo   - Portable:    Hesabdari-Meh-Client *.exe
    echo.
    echo   On first launch, enter your Central Server IP/Domain to connect.
    echo ===========================================================================
) else (
    echo [ERROR] Electron Client packaging failed. Check logs above.
)
pause
