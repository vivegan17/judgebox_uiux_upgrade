# JudgeBox

A self-hosted online judge for college coding clubs and labs. Students solve problems in C++, C or Python and get a verdict in seconds. Teachers add problems and run contests with a live leaderboard, all from the browser.

Built with FastAPI, PostgreSQL (SQLAlchemy 2), Redis/RQ, and Monaco Editor behind Caddy HTTPS. Runs untrusted code in isolated Docker containers or a Wasmtime WebAssembly sandbox using Zig and CPython.
