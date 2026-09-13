# 🛡️ miownspace — Private Desktop Web Browser

**miownspace** is an incognito-by-default, telemetry-free desktop web browser built with Chromium and Electron. Designed as your personal digital sanctuary, it comes equipped with:
- **`mispace4frends`**: Personalized friend invitations via **WhatsApp & Facebook** with your own **Name** and **Profile Picture**.
- **`Screen Sharing`**: Full screen and application window capture engine with live source thumbnails and WebRTC streaming.
- **`My Projects`**: Developer web app launcher with 1-click port presets (`:5173`, `:3000`, `:8000`, `:8080`, `:4321`).
- **`Privacy Shield`**: Intercepts and blocks 74+ ad networks, telemetry trackers, and fingerprinting scripts.

---

## 🌟 New Features in v1.2.0

### 1. 🖥️ Screen Sharing Engine
- **Hardware-Accelerated Window & Screen Capture**: Uses Electron's `desktopCapturer` API to detect all active monitors and running application windows.
- **Live Thumbnail Source Picker**: Click **"Share Screen"** in the top toolbar to see live thumbnails of all your displays and windows.
- **WebRTC Meeting Integration**: Full support for video calls and screen sharing in private peer rooms (Jitsi Meet, Discord, Google Meet) without permission prompts.

### 2. 👥 WhatsApp & Facebook Personalized Invites (`mispace4frends`)
- **My Inviter Identity**:
  - Upload your own **Profile Photo** (saved locally in high resolution).
  - Set your **Display Name** (e.g. *Alex Rivera*).
- **Sanctuary VIP Pass**:
  - Live preview card displaying your photo, name, and personal invite token.
- **1-Click WhatsApp Sharing**:
  - Opens WhatsApp with a pre-formatted invitation message mentioning your name and sanctuary link.
- **1-Click Facebook Sharing**:
  - Opens Facebook share dialog with your personal invite token so friends recognize you immediately.

### 3. 🖱️ Complete Right-Click Context Menu
- Right-click anywhere (inputs, address bar, scratchpad, web pages) for:
  - **Paste / Paste as Plain Text**
  - **Copy / Cut**
  - **Select All**
  - **Search with miownspace**
  - **Inspect Element**

---

## 🚀 How to Launch

### Option A: 1-Click Launch
Double-click `launch.bat` in this folder.

### Option B: Terminal / PowerShell
```powershell
cd C:\Users\Administrator\.gemini\antigravity\scratch\my-own-space
npm start
```

---

## ⌨️ Keyboard Shortcuts
| Shortcut | Action |
| :--- | :--- |
| `Ctrl + T` | Open a new private tab |
| `Ctrl + W` | Close the active tab |
| `Ctrl + Shift + W` | **Emergency Panic Wipe** (Purge memory & reset) |
| `Ctrl + R` | Reload current page |
| `Alt + Left` | Go Back |
| `Alt + Right` | Go Forward |
| `Alt + Home` | Return to miownspace Sanctuary Home |
| `Esc` | Close active popups / modals |
