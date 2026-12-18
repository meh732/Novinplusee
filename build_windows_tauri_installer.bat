@echo off
chcp 65001 >nul
title Hesabdari-Meh - Build Lightweight Tauri Client (No PostgreSQL)
echo ===================================================================
echo   Hesabdari-Meh - Lightweight Tauri Client Setup (.exe)
echo   (Zero PostgreSQL / Zero Local Server - Connects to Central Server)
echo ===================================================================
echo.
echo Key features of Tauri Client:
echo  1. Ultra-lightweight Windows Setup (.exe) using native WebView2
echo  2. Zero PostgreSQL or database engine installed on client machines
echo  3. Connects directly to your Central Linux or Electron Server (LAN/Domain)
echo  4. Server URL switcher built right into the Login screen
echo ===================================================================
echo.

echo [Step 1/2] Checking Rust/Cargo toolchain...
where cargo >nul 2>nul
if %ERRORLEVEL% neq 0 (
    echo.
    echo [ERROR] Rust toolchain not found on this machine.
    echo Install Rust once from https://rustup.rs and re-run this script.
    echo.
    pause
    exit /b 1
)

echo.
echo [Step 2/2] Building lightweight Tauri Client installer...
call npm run build:tauri-client

if %ERRORLEVEL% equ 0 (
    echo.
    echo ===================================================================
    echo  Tauri Client Build Completed Successfully!
    echo.
    echo  Installer location:
    echo  src-tauri\target\release\bundle\nsis\Hesabdari-Meh-Client_1.0.0_x64-setup.exe
    echo ===================================================================
) else (
    echo.
    echo [ERROR] Tauri build failed. If disk space is low, run: npm run clean:tauri
)
pause
