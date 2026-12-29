# Tidewater Console

## Run your AWS from one page

Home shows what needs you today, with the button to deal with it right beside it. The first tool is
for Amazon S3, and more are coming. It all runs on your own computer.

![Tidewater's Home page: a list of what needs action today, with a button beside each line](docs/images/readme/home.png)

*Home, with made-up data.*

**[Install it](#install)**: you paste one block, then your browser leads you through the rest. It's free to use, with the source code open to read and change.

## What you get

### Know what needs you

- **One list of what needs action.** The most serious comes first, with the button that deals with it.
- **A weekly summary.** Problems, costs and changes in the last 7 days, from all your tools.
- **Find things fast.** Press Ctrl K to jump to any page.

### A tool for each part of AWS

You can use Tidewater for Amazon S3 today. The others are coming.

| Tool | What you do with it | |
|---|---|---|
| Tidewater for Amazon S3 | Make safe buckets, and know who can open them | Ready |
| Tidewater for Amazon EC2 | Run all your servers from one page | Coming |
| Tidewater for Amazon Redshift | Run your data warehouse from one page | Coming |
| Tidewater for Amazon Athena | Run SQL on your files in Amazon S3 | Coming |
| Tidewater Ledger | Know what AWS costs you, before the bill comes | Coming |

You can write a tool of your own too: see [Plug a tool in](#plug-a-tool-in).

### Stay in control

- **You decide what each tool may do.** Start with only looking, and allow more when you're ready. AWS enforces it.
- **See a change before it's made.** You read what will happen, then you confirm it.
- **Take a tool out again.** Each one has its own stack, so you can remove one and the others keep working.
- **Keep your password to yourself.** You sign in on AWS's own pages. Tidewater never gets your AWS password.

### Ready for your team

- **Sign in with AWS.** Your team uses the sign-in it already has, with AWS IAM Identity Center.
- **The same names and tags everywhere.** Set your rules once, and every tool uses them.
- **Nine themes.** Light and dark, one with high contrast and one that is safe for color blindness.

## Install

You paste one block into a terminal, then do the rest in your browser.

**What you need**

- A server or a computer that is always on, with an Intel or AMD processor (64-bit; not ARM), Ubuntu 26.04 or Debian 13,
  and a user on it that may use `sudo`.
- An AWS account, a little later in the setup, and a sign-in there that is an administrator. The setup helps you make an
  account if you have none.

### 1. Install the console

**Why:** the console is the website that Tidewater's tools live in. It runs on your own computer.

**What to do:** copy the whole block, paste it into a terminal on that computer, and press Enter. It doesn't matter which
folder you are in.

```bash
sudo apt update &&
sudo apt install -y curl &&
sudo curl -fsSLo /usr/share/keyrings/tidewater-archive-keyring.gpg \
  https://apt.tidewater.tools/tidewater-archive-keyring.gpg &&
sudo curl -fsSLo /etc/apt/sources.list.d/tidewater.sources \
  https://apt.tidewater.tools/tidewater-stable.sources &&
sudo apt update &&
sudo apt install -y tidewater-console
```

What each line does:

1. Refreshes the list of software.
2. Installs curl, a download tool.
3. Saves Tidewater's signing key, so your computer can check the download is genuine.
4. Tells your computer where Tidewater's software is.
5. Refreshes the list again.
6. Installs the Tidewater console. No tool is installed yet.

**What you should see:** "TIDEWATER IS INSTALLED" and a link. Ubuntu may print a few lines after it, so scroll up a little.
Nothing has happened in AWS.

### 2. Open the link

**Why:** the link has a setup code in it. The code proves that you are the person who installed Tidewater.

**What to do:**

1. Open the link on any computer on the same network.
2. Your browser shows a warning the first time. That is expected: Tidewater made its own certificate, and your browser hasn't
   seen it before. The connection is still encrypted.
   - Chrome: choose "Advanced", then "Proceed to 192.0.2.10 (unsafe)".
   - Edge: choose "Advanced", then "Continue to 192.0.2.10 (unsafe)".
   - Firefox: choose "Advanced", then "Accept the Risk and Continue".
   - Safari: choose "Show Details", then "visit this website", then "Visit Website".

   Your own address is in place of 192.0.2.10.

**What you should see:** the page "Create the admin account".

**The link doesn't work?** Open the address printed under it, and type the setup code that is printed there too. The code works for
60 minutes. For a new one, run `sudo tidewater-console setup-code`.

## First setup

The setup asks for one thing at a time. The bar at the top shows which step you are on. Your place is saved, so you can close the
page and come back, and **Back** always works. Nothing is made in AWS until you choose the **Submit** button on AWS's own page.

### 1. Create the admin account

**Why:** this account runs the whole console. It is also your way back in if AWS sign-in ever fails.

**What to do:** choose a name and a password of at least 14 characters. Then press **Next: choose how to sign in**.

**What you should see:** the question "How do you want to sign in from now on?".

### 2. Choose how to sign in

**Why:** this decides how people open Tidewater every day. You can change it later in Settings.

**What to do:** choose one.

- **With AWS** is best for a team. People use the sign-in they already have for AWS (AWS IAM Identity Center). It takes 10 to 20
  minutes on AWS's pages and is free. You can put it off with **Do this later**. If your AWS account is on AWS's free plan,
  turning on IAM Identity Center ends its free credits.
- **With the admin account only** is fine if you are the only one who uses Tidewater.

**What you should see:** the question "Which AWS account should Tidewater manage?".

### 3. Choose the AWS account and the region

**Why:** your tools work in one AWS account. You choose it once, and every tool uses it. You need to be an administrator of that
account, because later steps are done in AWS.

**What to do:**

1. Say which account it is: one you already have, a new one only for Tidewater, or your first AWS account. The page shows
   the steps for each.
2. Press **Open AWS** and sign in to that account.
3. Copy its account number. Choose the account name at the top right of AWS's page; the number is beside "Account ID".
4. Come back to Tidewater and paste the number. It has 12 digits.
5. Choose a region. A region is one of AWS's locations. Tidewater makes new things there. If you're not sure, keep the one shown.
6. If you have your own page for signing in to AWS, add its address. The buttons in Tidewater then open AWS in the right account.
   You can leave this empty.

**What you should see:** the next step of the setup. Nothing has changed in AWS. You can change the number until Tidewater manages your
first tool.

### 4. Set up AWS sign-in, if you chose it

**Why:** AWS has to know Tidewater before people can use their AWS sign-in here.

**What to do:** follow the pages. Each one opens the right page of AWS and names the buttons there. In short:

1. **Choose your AWS sign-in method.** Look at what AWS's sign-in page asks for first: a username, or an email address. Then give the number of the
   account that holds your AWS sign-ins. Tidewater calls it your **main AWS account**. If you have only one account, it's that one.
2. **Turn on IAM Identity Center**, if you don't have it yet, and add yourself as a user.
3. **Add Tidewater in AWS.** You add it to the list of applications in IAM Identity Center. That lets people sign in. It doesn't give Tidewater
   access to anything in your main AWS account.
   1. In IAM Identity Center, choose **Applications**, then the **Add application** button.
   2. Pick "I have an application I want to set up" and "SAML 2.0". Name it Tidewater.
   3. Download a file from AWS, and give that file to Tidewater. Tidewater uses it to check that a sign-in really comes from AWS.
   4. Give AWS a file from Tidewater. It tells AWS where to send people after they sign in.
   5. Choose the **Submit** button. AWS doesn't save the application until you do.
4. **Name and email settings in AWS.** Add the values the page shows. When someone signs in, AWS then passes on their name, email and
   groups. Tidewater needs these to know who is signing in and whether they're an admin.
5. **Make the group for admins.** Add yourself, copy the group's ID to Tidewater, and assign the group to the application.
6. **Test the sign-in.** When it works, turn AWS sign-in on.

**What you should see:** the test signs you in with AWS. If the test fails, nothing is lost: the admin account always works. If AWS
doesn't seem to know your new group yet, sign out of AWS everywhere and test again.

### 5. Choose your tools

**Why:** each tool looks after one part of AWS. You decide which ones you want and what each may do.

**What to do:** tick a tool, then choose its level. For now there is one tool to tick, Amazon S3. **View** can only look. Higher levels can also change things. The page
says what each level can do, what it can never do, and what AWS charges for it. You can also choose just the console and add tools later.
Then press **Next: check your choices**.

**What you should see:** a list of everything you chose, with **Change** beside each line. Nothing has happened in AWS yet. If it is right,
press **Confirm and set up**. Tidewater installs the tools on this computer while you go on.

If Tidewater can't install tools on your computer by itself, it shows the command to run, for example
`sudo apt install -y tidewater-s3`. Run it, then press **Check again**.

### 6. Let Tidewater manage each tool

**Why:** this is where you give your permission, on AWS's own page. Each tool gets a stack of its own. A stack is AWS's name for a
set of things made from one file. Tidewater never gets your AWS password.

**What to do:** the page has the steps, and AWS opens in a window beside it. It takes about 3 minutes for each tool. With Amazon S3
as the example:

1. Press **Open CloudFormation in AWS**. If AWS asks for a role, choose an administrator role. Check that the account number and
   the region at the top right of AWS's page are the ones Tidewater shows.
2. In Tidewater, press **Download the setup file**. On AWS, choose **Upload a template file**, then **Choose file**, and pick
   `tidewater-s3-setup.yaml`. Choose the **Next** button.
3. Check that the stack name is `tidewater-s3`. If the box is empty, copy the name from Tidewater. Choose the **Next** button.
4. At the bottom of the next page, tick the box that starts "I acknowledge". AWS asks for this because the file makes a role.
   Choose the **Next** button.
5. Choose the **Submit** button. This is the moment things are made in AWS.
6. Wait about 2 minutes, until AWS says **CREATE_COMPLETE**. Open the tab **Outputs** and open the link in the row
   **FinishInTidewater**.

**What you should see:** the Tidewater window shows the next step by itself. Tidewater tests the connection, then says that the tool is
on. After the last tool it says "Tidewater is ready".

**The link didn't bring you back?** Press **The link on AWS didn’t bring me back** in Tidewater. On AWS, copy the value in the row
**ConnectionValue**, paste it in Tidewater, and press **Test the connection**. The value isn't a password.

**AWS shows an error?** AWS removes what it had started, so nothing is left half made. The tab **Events** has the reason, in the first
line in red. Usually your sign-in may not make roles, or an earlier try left the same role or stack behind.

What a tool makes in AWS and what that costs is in the tool's own README.

## Add a tool later

**Why:** you can start with just the console, or add a new tool when it comes out. A new tool uses the account, region and sign-in you already chose, so Tidewater doesn't ask again.

**What to do:**

1. On Home, or in the menu, press **Add a tool**. Then press **Add** beside the one you want.
2. Choose what it may do.
3. Check your choice, then press **Confirm and set up**.
4. Do the same steps on AWS as in [Let Tidewater manage each tool](#6-let-tidewater-manage-each-tool).

**What you should see:** the tool in the menu, and a page that says it is on. Your other tools stay as they are.

## Change what a tool may do

**Why:** you may want a tool to do more, or less, than you first chose.

**What to do:**

1. Open **Settings**, then the tool's name. Under **What Tidewater may do here**, press **Change what it may do** and choose a level.
2. Download the new setup file, then press **Open the stack in AWS**.
3. On AWS, choose the tool's stack, then **Update**. Choose **Replace existing template** and upload the new file.
4. Change nothing on the next pages. Tick the box that starts "I acknowledge", then choose the **Submit** button.
5. When AWS says **UPDATE_COMPLETE**, open the tab **Outputs** and open the link in the row **FinishInTidewater**.

**What you should see:** the new level on the tool's overview. Nothing changes until you choose the **Submit** button.

## Upgrading

Nothing updates by itself. **Settings > Updates** shows each part with the version on this computer and the newest one.

**What to do:**

1. Read the changelog of each part that changes, above all its Breaking entries. It says when a tool needs a new setup file in
   AWS. To give it one, follow [Change what a tool may do](#change-what-a-tool-may-do) and keep the same level.

2. Update the console and every Tidewater tool. Nothing else on the computer changes, and nothing changes in AWS:

   ```bash
   sudo apt update && sudo apt install --only-upgrade 'tidewater*'
   ```

3. Sign in again. An update signs everyone out.

**What you should see:** the new versions in **Settings > Updates**. Your settings, the admin account and the certificate are kept.

**If an update stops half-way**, the console stays on, but Amazon S3 may be off. Your settings are kept.
Run this, and then the update line again:

```bash
sudo dpkg --configure -a
```

**To go back**, run `tidewater-console rollback`. It changes nothing by itself. It prints the command that installs the versions from
before, if they can still be downloaded.

More: docs/apt.md, "Updates". Security fixes: SECURITY.md.

## Disconnect a tool from AWS

**Why:** removing a program from your computer removes nothing in AWS. To take a tool out completely, disconnect it first.

**What to do:**

1. Open **Settings**, then **AWS connection**. There is a row for each tool.
2. Press **Disconnect**, and confirm it. This computer can't sign in to AWS for that tool any more.
3. Press **Open the stack in AWS**. Choose the tool's stack (for Amazon S3 it is `tidewater-s3`), then **Delete**, and confirm it.
4. Go back to Tidewater and press **I’ve deleted the stack**.

**What you should see:** the tool is no longer connected, and your other tools still are. The things you made with the tool stay in AWS,
such as your buckets and files, and AWS goes on charging for them. The tool's README lists what stays.

**Only for a while?** Open the tool's settings and press **Turn off for now**. The tool sends nothing to AWS until you press
**Connect again**. The stack stays the same.

## Uninstall

### Remove one tool

**What to do:** open the tool's page in Settings and press **Remove**. Or run the command for that tool, for example:

```bash
sudo apt remove tidewater-s3
```

**What you should see:** the tool is gone from the menu. Its settings on this computer and its stack in AWS stay. If you don't want
those either, [disconnect the tool](#disconnect-a-tool-from-aws) before you remove it.

### Remove Tidewater

This removes the console and every tool, because the tools need the console. It keeps the settings, the admin account and the certificate:

```bash
sudo apt remove tidewater-console
```

To delete those too and start again from nothing, [disconnect each tool](#disconnect-a-tool-from-aws) first. Then run these two
commands. If you have other tools than Amazon S3, add their names to the first one:

```bash
sudo apt purge tidewater-s3 tidewater-console
```

```bash
sudo apt autoremove
```

**What you should see:** a list from apt of what stays:

- **The system user `tidewater`.** When no Tidewater package is left, you can remove it with `sudo userdel tidewater`. A new
  install makes it again.
- **Anything made in AWS.** It stays until you delete it there.

To start again, follow [Install](#install). You get a new setup code and a new certificate.

## Plug a tool in

You can write a tool of your own and show it in the console. How that works, and every setting of the console, is in docs/settings.md.
What a tool has to offer is in docs/console-plugins.md.

## Licence

Free to use, with the source code open to read and change, under the Functional Source License (FSL-1.1-ALv2). The one limit: you
may not offer it, or something much like it, to others as a competing commercial product or service. Two years after its release,
each version also becomes available under the Apache License 2.0.
