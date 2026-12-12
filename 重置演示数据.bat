@echo off
chcp 65001 >nul
cd /d "%~dp0"
echo 正在重置演示数据...
node server\seed.mjs
pause
