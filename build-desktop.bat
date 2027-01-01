@echo off
cd /d "%~dp0"
python -m PyInstaller --noconsole --name NOVA-Chart --onefile --add-data "index.html;." --add-data "styles.css;." --add-data "app.js;." --add-data "symbol-utils.js;." --add-data "ml-paper-model.js;." desktop.py
