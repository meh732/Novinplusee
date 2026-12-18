@echo off
chcp 65001 >nul
title Hesabdari Meh - Build Self-Contained Electron Server (PostgreSQL + LAN)
echo ===========================================================================
echo   Hesabdari Meh - Self-Contained Electron Server Installer Builder
echo   Includes: App + Node Runtime + Embedded PostgreSQL + Auto LAN Firewall
echo ===========================================================================
echo.

where node >nul 2>nul
if %ERRORLEVEL% neq 0 (
    echo [ERROR] Node.js v20+ is required on the build machine.
    echo Download from: https://nodejs.org
    pause
    exit /b 1
)

if not exist node_modules (
    echo [1/3] Installing npm dependencies...
    call npm install
    if %ERRORLEVEL% neq 0 (
        echo [ERROR] npm install failed.
        pause
        exit /b 1
    )
)

echo [2/3] Building production web assets & server bundle...
call npm run build
if %ERRORLEVEL% neq 0 (
    echo [ERROR] Production build failed.
    pause
    exit /b 1
)

echo [3/3] Packaging Windows Electron Server (NSIS Setup + Portable EXE)...
call npm run build:electron-server:win
if %ERRORLEVEL% equ 0 (
    echo.
    echo ===========================================================================
    echo   [SUCCESS] Self-Contained Electron Server Package is Ready!
    echo   Output folder: release\server\
    echo   - Installer:   Hesabdari-Meh-Server Setup *.exe
    echo   - Portable:    Hesabdari-Meh-Server *.exe
    echo.
    echo   * Zero external PostgreSQL or Node.js required on target server PC!
    echo   * Auto-binds 0.0.0.0 and opens Windows Firewall for LAN sharing.
    echo   * Port is configurable inside Settings, Tray Menu, or --port=XXXX.
    echo ===========================================================================
) else (
    echo [ERROR] Electron Server packaging failed. Check logs above.
)
pause
