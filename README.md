# Persian Accounting Web Application

A modern, fast, and comprehensive Persian accounting and financial management web system built with React, Vite, Tailwind CSS, and Node.js.

## 🪟 راهنمای ساخت فایل نصبی ویندوز با تائوری (Tauri Setup .exe Installer)

برای ساخت فایل نصبی رسمی، حرفه‌ای و فوق‌سریع تحت ویندوز، سامانه به موتور **Tauri v2** مجهز است.

### مراحل ساخت فایل نصبی ویندوز (Setup.exe):

۱. **پیش‌نیاز (فقط یک‌بار روی ویندوز):**
   - نصب **Rust** از سایت رسمی [rustup.rs](https://rustup.rs) (اجرای فایل `rustup-init.exe`)
   - ابزار WebView2 (به‌صورت پیش‌فرض روی ویندوز ۱۰ و ۱۱ نصب است)

۲. **دستور ساخت فایل نصبی ویندوز:**
   ```bash
   npm run package:windows
   ```
   *(یا معادل آن: `npm run dist:tauri` یا دوبار کلیک روی `build_windows_tauri_installer.bat`)*

   > 📁 **محل فایل خروجی:**
   > `src-tauri\target\release\bundle\nsis\Hesabdari-Meh_1.0.0_x64-setup.exe`
   >
   > ✅ **ویژگی‌های فایل نصبی تائوری:**
   > - فایل نصبی استاندارد تک‌فایلی (Windows Setup Installer)
   > - مصرف رم فوق‌العاده پایین (کمتر از ۳۰ مگابایت)
   > - باز شدن آنی و بدون تأخیر با رندرینگ نیتیو WebView2
   > - ایجاد خودکار آیکون روی دسکتاپ، منوی استارت و قابلیت حذف از ویندوز (Uninstall)

---

### دستورات سرور مرکزی ویندوز (در صورت نیاز به اجرای سرور روی کامپیوتر اصلی ویندوز):
```bash
npm run package:server
```
> خروجی: در پوشه `dist-server/Hesabdari-Meh-Server.exe` سرور پرتابل ویندوز ایجاد می‌شود.

---

## 🚀 One-Line Installation on Linux (Ubuntu / Debian / CentOS / AlmaLinux)

Run the following command in your server terminal as `root` (or with `sudo`):

```bash
bash <(curl -Ls https://raw.githubusercontent.com/meh732/Novinplusee/main/install.sh)
```

or via `wget`:

```bash
bash <(wget -qO- https://raw.githubusercontent.com/meh732/Novinplusee/main/install.sh)
```

---

## 🛠 Management Panel (CLI)

After installation, simply type `accounting` anywhere in your terminal to open the interactive Sanaei-style management menu:

```bash
accounting
```

### Interactive Menu Overview:

```text
====================================================================
           Persian Accounting System - Linux CLI Manager            
====================================================================
  Repository:  https://github.com/meh732/Novinplusee.git
  App Path:    /var/www/accounting
  Backup Path: /var/backups/accounting
  Status:      ● Running (Active) on port 3000
====================================================================
  1.  Install Accounting App
  2.  Update App (Auto-Backup First)
  3.  Uninstall App (Auto-Backup First)
--------------------------------------------------------------------
  4.  Start Service
  5.  Stop Service
  6.  Restart Service
  7.  View Service Status
  8.  View Live Logs (journalctl)
--------------------------------------------------------------------
  9.  Change Web Port
 10.  Create Full System Backup
 11.  Restore from Backup
 12.  Toggle Auto-Start on Boot
--------------------------------------------------------------------
  0.  Exit
====================================================================
```

---

## ⚡ Direct CLI Commands

You can also run commands non-interactively:

- **Start Service:** `accounting start`
- **Stop Service:** `accounting stop`
- **Restart Service:** `accounting restart`
- **View Status:** `accounting status`
- **View Real-Time Logs:** `accounting logs`
- **Update System:** `accounting update` *(Automatically creates full backup first)*
- **Create Backup:** `accounting backup`
- **Restore Backup:** `accounting restore`
- **Uninstall:** `accounting uninstall` *(Automatically creates safety backup first)*

---

## 🛡️ Automatic Backup Safety
- Before **ANY update**, a full archive is automatically saved to `/var/backups/accounting/accounting_backup_pre_update_<TIMESTAMP>.tar.gz`.
- Before **ANY uninstallation**, a full archive is saved to `/var/backups/accounting/accounting_backup_pre_uninstall_<TIMESTAMP>.tar.gz`.

---

## 🌐 Nginx Reverse Proxy & SSL (Optional)

If you want to bind a domain with HTTPS on port 80/443:

```nginx
server {
    listen 80;
    server_name your-domain.com;

    location / {
        proxy_pass http://127.0.0.1:3000;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection 'upgrade';
        proxy_set_header Host $host;
        proxy_cache_bypass $http_upgrade;
    }
}
```
