@echo off
rem usage:  test.bat "C:\path\model.stl" 15      (second value = infill %)
curl.exe -F "file=@%~1" -F layer=0.20 -F infill=%2 -F mat=PLA http://localhost:3000/slice
echo.
pause
