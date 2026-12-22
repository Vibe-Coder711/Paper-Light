# Security policy

## Supported versions

Only the **latest release** receives fixes. Please update before reporting.

## Reporting a vulnerability

Please **do not open a public issue** for security problems.

Use GitHub's private reporting instead: open the **Security** tab of this repository and choose **Report a vulnerability**. Include the version, your system, and steps to reproduce. You will get a reply as soon as possible.

## Verifying your download

Every release publishes a `SHA256SUMS.txt` file. Compare it with your download:

```powershell
Get-FileHash .\Paperlight-Windows-Setup.exe -Algorithm SHA256
```

```bash
sha256sum Paperlight-Android.apk
```
