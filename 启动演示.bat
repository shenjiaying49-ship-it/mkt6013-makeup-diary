@echo off
chcp 65001 >nul
cd /d "%~dp0"
echo 正在启动「我的妆容日记」演示服务...
start "妆容日记演示服务" cmd /k "node server\index.mjs"
timeout /t 2 >nul
start "" http://127.0.0.1:8764
echo 浏览器已打开。关闭「妆容日记演示服务」窗口即可停止服务。
