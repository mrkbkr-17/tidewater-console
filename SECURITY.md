# Security

## Report a problem

Please report it privately, not in a public issue, pull request or discussion. On this repository's GitHub page open
**Security**, then **Report a vulnerability**. Only you and the maintainers can read it.

If that button is not there, open an issue that says only "I have a security problem to report", with no details, and
wait for a private way to send them.

Tell us, as far as you know:

- the version (Operate > About shows the console, the release set and each tool);
- what someone could do with the problem, and what they need first (a sign-in, access to the machine);
- the steps to see it, in sample mode if you can.

Leave out real passwords, keys, tokens, account numbers and other people's data. Test only on your own installation.

A problem in one tool (Tidewater for Amazon S3, Tidewater for Amazon Redshift) or in the shared toolkit belongs in that tool's repository.
Not sure which one? Report it here.

## What we promise

- **Fixes do not wait for the weekly release.** Once a fix is ready, it goes out the same day as a patch version
  (0.9.0 to 0.9.1), after the same tests as every release.
- **We say so.** Each fix gets a GitHub security advisory and a changelog entry that starts "Security fix:". The
  console marks the release as a security fix on Settings > Updates.
- **You choose when.** Nothing updates by itself. [Upgrading](README.md#upgrading) has the steps, and the way back.
- **Credit** in the advisory if you want it.

## Which versions get fixes

The newest Stable release set. Fixes are not made for older versions: upgrade to the newest set to get them. Edge gets
the fix too, but it is less tested.

No release set has been published yet. The promise above starts with the first one; until then fixes go to the main
branch.
