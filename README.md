Instagram Multi-Account Analytics
=================================

How to deploy:
1) Create repository on GitHub and push these files OR upload to Railway (Empty Project -> Upload files).
2) Set environment variables (Railway > Variables):
   - CRON_HOUR (optional, default 3)
   - ACCOUNTS (JSON array of accounts, each with {name,id,token})
     Example:
     [{"name":"Store A","id":"178414...","token":"EAAG..."},{"name":"Store B","id":"178414...","token":"EAAG..."}]
3) Start the project (Railway will run `npm install` then `npm start`).
4) Open the Railway URL -> Dashboard UI will be served.

Security notes:
- Do NOT put tokens in public code. Use Railway environment variables.
- Tokens privilege access to your Instagram insights.
