Option Explicit
Dim fso, shell, appDir, desktopDir, shortcutPath, lnk
Set fso = CreateObject("Scripting.FileSystemObject")
Set shell = CreateObject("WScript.Shell")

appDir = fso.GetParentFolderName(WScript.ScriptFullName)
desktopDir = shell.SpecialFolders("Desktop")
shortcutPath = desktopDir & "\Yora Paint.lnk"

Set lnk = shell.CreateShortcut(shortcutPath)
lnk.TargetPath = appDir & "\Yora Paint.vbs"
lnk.WorkingDirectory = appDir
lnk.IconLocation = appDir & "\yora-paint.ico,0"
lnk.Description = "Yora Paint - Editor Thumbnail & Gambar Ringan"
lnk.Save

MsgBox "Shortcut 'Yora Paint' dengan ikon resmi sudah dibuat di Desktop!", 64, "Yora Paint"
