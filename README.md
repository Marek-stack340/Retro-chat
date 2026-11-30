# Oddych Chat — New

Oddych chat is a retro-themed multi-user chat web app built with Node.js, Express, Socket.io, and a minimal frontend.

Run locally
```
npm install
npm start
```

Then open http://localhost:3000

Account storage on an Ubuntu VM

Accounts, bcrypt password hashes, and roles are stored in a private JSON file; no database is used. The default local file is ignored at `private/accounts.json`. On a Google Cloud VM, keep it outside the repository and web root, for example `/var/lib/cavkochat/accounts.json`.

1. Connect to the VM over SSH. Find the Node service and inspect its Linux user and working directory:

	```sh
	sudo systemctl list-units --type=service --all | grep -Ei 'chat|node|pm2'
	sudo systemctl cat YOUR_SERVICE.service
	```

	From the unit, note `User=`, `WorkingDirectory=`, and the service name. Set these values in your SSH shell (use the actual values from the VM):

	```sh
	NODE_USER='USER_FROM_SERVICE'
	NODE_GROUP="$(id -gn "$NODE_USER")"
	APP_DIR='/absolute/path/to/Retro-chat'
	SERVICE='YOUR_SERVICE.service'
	```

2. Create the private data directory, owned by the Node service user:

	```sh
	sudo install -d -o "$NODE_USER" -g "$NODE_GROUP" -m 700 /var/lib/cavkochat
	```

3. From the interactive SSH terminal, initialize the first owner account. This command creates `/var/lib/cavkochat/accounts.json`; do not create or edit that JSON file by hand:

	```sh
	sudo -u "$NODE_USER" -H env APP_DIR="$APP_DIR" CHAT_ACCOUNTS_FILE=/var/lib/cavkochat/accounts.json bash -c 'cd "$APP_DIR" && npm run accounts:init'
	```

	Enter the owner's chat username and password at the prompts. The password is not displayed (asterisks are shown). The file is created with mode `600`.

	If that username already has a regular account and the store has no owner yet, bootstrap promotes that account to the first owner and replaces its password with the new one entered here.

4. Add this line to the application's `.env` file so the service uses the same account file:

	```sh
	sudo nano "$APP_DIR/.env"
	```

	Add `CHAT_ACCOUNTS_FILE=/var/lib/cavkochat/accounts.json`, save, and exit. Then restart and check the service:

	```sh
	sudo systemctl restart "$SERVICE"
	sudo systemctl status "$SERVICE" --no-pager
	sudo stat -c '%U %a %n' /var/lib/cavkochat /var/lib/cavkochat/accounts.json
	```

	The directory should show mode `700` and the JSON file `600`.

5. Sign in as the initialized owner. Other moderators must register accounts with passwords, then the owner can assign them the moderator role in the moderation center.

Google sign-in

1. In Google Cloud Console, configure the OAuth consent screen and create an OAuth client ID of type **Web application**.
2. Add the exact callback URL to **Authorized redirect URIs**: `https://YOUR_DOMAIN/auth/google/callback` (use `http://localhost:3000/auth/google/callback` for local development).
3. Add the credentials to the server's ignored `.env` file:

	```sh
	GOOGLE_CLIENT_ID=YOUR_WEB_CLIENT_ID
	GOOGLE_CLIENT_SECRET=YOUR_WEB_CLIENT_SECRET
	GOOGLE_REDIRECT_URI=https://YOUR_DOMAIN/auth/google/callback
	```

	Use the localhost callback URL in `GOOGLE_REDIRECT_URI` when testing locally. Never expose or commit the client secret.
4. Restart the Node server. The first Google sign-in creates a chat account with a generated username and stores Google's stable subject ID in the private account file. Existing accounts are not automatically linked by email or username.

Run one Node server process against this file store. Back up the JSON file securely; it contains bcrypt hashes and assigned roles.

Weekly challenge streaks and gold cups are stored separately in `private/weekly-challenge.json` with private file permissions. Set `CHAT_WEEKLY_CHALLENGE_FILE` in the server environment to keep this file in another persistent location; back it up with the account file.

Docker / Google Cloud Run

This repository includes a `Dockerfile` and `cloudbuild.yaml` for optional Google Cloud Run deployment. Configure `CHAT_ACCOUNTS_FILE` to point to persistent mounted storage; the container's temporary filesystem is not suitable for account data.

Build and push using Cloud Build

```
gcloud auth login
gcloud config set project YOUR_PROJECT_ID
gcloud builds submit --tag gcr.io/YOUR_PROJECT_ID/oddych-chat
```

Deploy to Cloud Run

```
gcloud run deploy oddych-chat --image gcr.io/YOUR_PROJECT_ID/oddych-chat --platform managed --region YOUR_REGION --allow-unauthenticated
```

Notes
- If you need to restore previous project files, see `README.old.md` and `package.old.json`.
