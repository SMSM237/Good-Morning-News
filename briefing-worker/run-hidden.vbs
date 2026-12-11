Option Explicit
Dim args, files, shell, command, mode, result
Set args = WScript.Arguments
If args.Count <> 4 Then WScript.Quit 64
mode = args(2)
If mode <> "prepare" And mode <> "notify" And mode <> "recover" And mode <> "probe" Then WScript.Quit 64
Set files = CreateObject("Scripting.FileSystemObject")
If Not files.FileExists(args(0)) Or Not files.FileExists(args(1)) Or Not files.FileExists(args(3)) Then WScript.Quit 66
Dim value
For Each value In args
  If InStr(value, Chr(34)) > 0 Then WScript.Quit 64
Next
command = Quote(args(0)) & " -NoProfile -NonInteractive -WindowStyle Hidden -File " & Quote(args(1)) & " -Mode " & mode & " -NodePath " & Quote(args(3))
Set shell = CreateObject("WScript.Shell")
result = shell.Run(command, 0, True)
WScript.Quit result
Function Quote(value)
  Quote = Chr(34) & value & Chr(34)
End Function
