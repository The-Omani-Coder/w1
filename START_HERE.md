# START HERE — Running WATEEN (وتين)

## 1. One-time setup (only the first time)

1. **Install Node.js** (free): go to <https://nodejs.org>, download the **LTS** version (must be **22.13 or newer**) and install it with the default options.
2. **Extract the ZIP**: right-click `WATEEN_FINAL_READY_TO_RUN.zip` → **Extract All…**. Do not run it from inside the ZIP.
3. Make sure you have **internet** the first time. The launcher downloads the website's packages once (a few minutes).

## 2. Start the website

Double-click **`START_WATEEN.bat`** in the extracted folder.

A black window opens. It checks everything, installs and builds on the first run, then opens the website in your browser at:

**<http://localhost:3000>**

(If port 3000 is busy, it uses 3001, 3002… and shows the address in the window.)

Demo logins (PIN **1234**): Patient `00000001` · Doctor `00000002` · Admin `00000003` · Tech Supervisor `00000004`. There are also one-click buttons in the login window.

## 3. Turn on the AI features (chatbot + Gemini Vision)

The website works without a key, but **chat, Gemini Vision and Voice AI analysis** need a free Google Gemini API key:

1. Get a key at <https://aistudio.google.com/apikey>.
2. In the WATEEN folder, open the file **`.env`** with Notepad (it is created on the first start).
3. Paste the key after `GEMINI_API_KEY=`, like `GEMINI_API_KEY=AIza...yourkey`, then save the file.
4. Close the WATEEN window and double-click `START_WATEEN.bat` again.

Keep the key private. Do not share the `.env` file, put it in screenshots, or upload it anywhere.

## 4. Stop the website

Close the black WATEEN window (or press **Ctrl + C** in it). Your data is kept in `database/wateen.db` and is still there next time.

## 5. Using the camera

The camera works at `http://localhost`. On another device or a public website it needs **https**. If the camera is blocked, use **Upload Image** instead.
