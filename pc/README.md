# Set up Pip’s PC

This gives Pip a Linux desktop of his own on a server, with the chat and his screen on one web page behind a password.

To try it without a server, see [On your own computer](#on-your-own-computer). There is also [a guide with pictures](https://jaeswift.xyz/agentpip/).

> [!CAUTION]
> **Pip never asks for approval here.** He can run any command, change or delete any file, install software and use the web on that desktop, and a web page or file he reads could try to trick him. The desktop is a Docker container, which keeps him out of the rest of the server but is not a perfect wall, and he can reach anything the server's network lets him reach. Best is a server used for nothing else. Never sign in to your own accounts on his desktop.
>
> He can also get at the Venice key you give him. Make him a key of his own, **with a spending limit**.

## What you need

- A Linux server with about 12 GB of memory (the container is capped at 8 GB, so other software on the server needs the rest) and 20 GB of free disk. Adding a swap file on the server keeps things alive when memory runs short. This was tried on Ubuntu 24.04 on an x86-64 server; other systems should work but have not been tried.
- A web address you can point at it, such as `pip.example.com`, with ports 80 and 443 open.
- A [Venice](https://venice.ai) API key.

The commands below are for Ubuntu or Debian, run as a user who can use `sudo`.

## 1. Point your address at the server

Where you manage your domain, add an **A** record for `pip.example.com` with your server's IP address. The rest of this guide needs it to be working.

## 2. Install what it runs on

Install Docker by following [Docker's own guide](https://docs.docker.com/engine/install/), including its Compose plugin. Then:

```sh
sudo apt-get update
sudo apt-get install -y git nginx apache2-utils certbot python3-certbot-nginx
```

## 3. Get Agent Pip and add your key

```sh
git clone https://github.com/JaeSwiftxyz/Agent-Pip.git
cd Agent-Pip
sudo install -m 600 /dev/null pc/venice-key.txt
sudo nano pc/venice-key.txt
```

Paste the key on the first line, then save with `Ctrl+O`, `Enter` and `Ctrl+X`. Git ignores this file, so it will not be shared if you publish your copy.

## 4. Start his computer

```sh
sudo docker compose -f pc/docker-compose.yml up -d --build
```

The first time downloads a few gigabytes. Give it half a minute after that, then check that Pip is up:

```sh
curl http://127.0.0.1:7421/api/config
```

You should see a line with `"configured":true` and `"ownComputer":true`. Nothing can be reached from outside the server yet.

## 5. Put a password and HTTPS in front

Choose a long password, as it is all that stands between the internet and Pip's computer. The first command asks for it, and the username here is `pip`:

```sh
sudo htpasswd -c /etc/nginx/.htpasswd-pip pip
sudo certbot certonly --nginx -d pip.example.com
```

Now put your own address into the nginx settings and turn them on. **Change `pip.example.com` in the first line** to your address:

```sh
ADDRESS=pip.example.com
sed "s/pip.example.com/$ADDRESS/g" pc/nginx.conf | sudo tee /etc/nginx/conf.d/pip-pc.conf > /dev/null
sudo nginx -t && sudo systemctl reload nginx
```

## 6. Say hello

Open `https://` and your address in a browser and sign in. Beneath the picture, **Pip**, **Both** and **Desktop** choose what you see, and **Full screen** lets you use his desktop yourself.

In the desktop app, press **Pip’s PC** at the top of the window and enter the same address, username and password.

## Looking after it

Run these in the `Agent-Pip` folder.

| To | Run |
| --- | --- |
| Update Pip | `git pull && sudo docker compose -f pc/docker-compose.yml up -d --build` |
| See what went wrong | `sudo docker logs --tail 50 pip-pc` |
| Turn him off | `sudo docker compose -f pc/docker-compose.yml stop` |
| Turn him on | `sudo docker compose -f pc/docker-compose.yml start` |
| Delete him **and all his files and chats** | `sudo docker compose -f pc/docker-compose.yml down -v` |

His files and your chats are kept when you update or restart. Programs he installed with `apt` survive a restart but not an update, so he will need to install those again.

Pip works web pages directly, without screenshots. If he says the browser cannot be controlled, close every Chromium window and ask again.

Using other windows on the screen costs more than plain chat, because every step sends Venice new screenshots. They are not shown in the chat, but are kept with it. The price so far is shown above the chat.

## On your own computer

Pip's PC can also run in Docker on the computer you are sitting at. It has been tried on a Mac with Apple silicon, using Colima with 4 GB of memory; Docker Desktop, Windows and Linux should work but have not been tried. Everything in the caution at the top still holds, and he can also reach other devices on your home network.

Install [Docker Desktop](https://docs.docker.com/desktop/) and open it. Then get the files, and put your Venice key on the first line of a new file, `pc/venice-key.txt`:

```sh
git clone https://github.com/JaeSwiftxyz/Agent-Pip.git
cd Agent-Pip
nano pc/venice-key.txt
```

Start his computer:

```sh
docker compose -f pc/docker-compose.yml -f pc/docker-compose.local.yml up -d --build
```

Give it half a minute, then open <http://localhost:7400>. Only your own computer can open that address, so there is no password. Use a browser for it: the desktop app only connects to a Pip's PC with an `https://` address.

The table above works here too. Leave out `sudo`, and put `-f pc/docker-compose.local.yml` after `-f pc/docker-compose.yml` in each command that has it.

## If something is wrong

- **502 Bad Gateway:** his computer is still starting, or has stopped. Look at the logs.
- **“Venice key needed”:** the key file is empty. Fix it, then run `sudo docker restart pip-pc`.
- **`venice-key.txt` is a folder:** Docker makes one when the file is missing at the first start. Run `down` as above without `-v`, delete the folder, and do step 3 again.
- **403 when you send a message:** the address in `/etc/nginx/conf.d/pip-pc.conf` is not exactly the one in your browser.
- **certbot fails:** the address does not point at this server yet, or port 80 is closed.
