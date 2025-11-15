require('dotenv').config();
const express = require('express');
const axios = require('axios');
const cron = require('node-cron');
const cors = require('cors');
const path = require('path');
const app = express();
app.use(express.json());
app.use(cors());
app.use(express.static('public'));

// CONFIG
// ACCOUNTS should be a JSON string in env, e.g.
// ACCOUNTS='[{"name":"Store A","id":"1784...","token":"EAAG..."}, {...}]'
const CRON_HOUR = process.env.CRON_HOUR || '3';
let ACCOUNTS = [];
try {
  if (process.env.ACCOUNTS) ACCOUNTS = JSON.parse(process.env.ACCOUNTS);
} catch (e) {
  console.error('Failed to parse ACCOUNTS env var:', e.message);
}

// in-memory cache for each account
const cache = {};

async function fetchUserInsights(account) {
  // account: {name, id, token}
  if(!account || !account.id || !account.token) throw new Error('invalid account');
  const since = Math.floor((Date.now() - (30*24*60*60*1000)) / 1000); // 30 days
  const until = Math.floor(Date.now()/1000);
  const metrics = ['impressions','reach','profile_views','website_clicks','video_views'];
  const results = {};
  for(const m of metrics){
    try{
      const url = `https://graph.facebook.com/v17.0/${account.id}/insights?metric=${m}&period=day&since=${since}&until=${until}&access_token=${account.token}`;
      const resp = await axios.get(url);
      results[m] = resp.data;
    }catch(e){
      results[m] = { error: e.response && e.response.data ? e.response.data : e.message };
    }
  }
  return results;
}

async function fetchMediaList(account, limit=50) {
  try{
    const fields = 'id,caption,media_type,permalink,timestamp,thumbnail_url';
    const url = `https://graph.facebook.com/v17.0/${account.id}/media?fields=${encodeURIComponent(fields)}&limit=${limit}&access_token=${account.token}`;
    const resp = await axios.get(url);
    const media = resp.data.data || [];
    // for each media try to fetch basic insights
    const out = [];
    for(const m of media){
      const row = Object.assign({}, m);
      try{
        const metrics = 'impressions,reach,engagement,video_views';
        const r = await axios.get(`https://graph.facebook.com/v17.0/${m.id}/insights?metric=${metrics}&access_token=${account.token}`);
        if(r.data && Array.isArray(r.data)){
          for(const it of r.data) {
            row[it.name] = (it.values && it.values.length) ? (typeof it.values[0].value==='object' ? it.values[0].value.reduce((a,b)=>a+Number(b||0),0) : it.values[0].value) : it.value;
          }
        }
      }catch(err){
        // ignore per media failures
        row._insight_error = err.response && err.response.data ? err.response.data : err.message;
      }
      out.push(row);
    }
    return out;
  }catch(e){
    return { error: e.response && e.response.data ? e.response.data : e.message };
  }
}

// endpoints
app.get('/api/accounts', (req,res)=>{
  const list = ACCOUNTS.map((a,idx)=>({idx, name: a.name||('acct-'+idx), id: a.id}));
  res.json({success:true, accounts: list});
});

app.get('/api/insights', async (req,res)=>{
  try{
    const idx = req.query.account;
    if(typeof idx === 'undefined') return res.status(400).json({success:false,error:'account param required'});
    const account = ACCOUNTS[idx];
    if(!account) return res.status(404).json({success:false,error:'account not found'});
    // if cached less than 10 minutes, return it
    const key = `insights_${idx}`;
    const now = Date.now();
    if(cache[key] && (now - cache[key].ts < 10*60*1000)) return res.json({success:true, data: cache[key].data, cached:true});
    const data = await fetchUserInsights(account);
    cache[key] = {ts:Date.now(), data};
    res.json({success:true, data, cached:false});
  }catch(e){
    res.status(500).json({success:false,error: e.response && e.response.data ? e.response.data : e.message});
  }
});

app.get('/api/media', async (req,res)=>{
  try{
    const idx = req.query.account;
    if(typeof idx === 'undefined') return res.status(400).json({success:false,error:'account param required'});
    const account = ACCOUNTS[idx];
    if(!account) return res.status(404).json({success:false,error:'account not found'});
    const data = await fetchMediaList(account, Number(req.query.limit||50));
    res.json({success:true, data});
  }catch(e){
    res.status(500).json({success:false,error: e.response && e.response.data ? e.response.data : e.message});
  }
});

app.get('/api/compare', async (req,res)=>{
  try{
    const a1 = req.query.acc1;
    const a2 = req.query.acc2;
    if(typeof a1 === 'undefined' || typeof a2 === 'undefined') return res.status(400).json({success:false,error:'acc1 and acc2 params required'});
    if(!ACCOUNTS[a1] || !ACCOUNTS[a2]) return res.status(404).json({success:false,error:'one or both accounts not found'});
    const [d1,d2] = await Promise.all([fetchUserInsights(ACCOUNTS[a1]), fetchUserInsights(ACCOUNTS[a2])]);
    res.json({success:true, compare:{a1:d1, a2:d2}});
  }catch(e){
    res.status(500).json({success:false,error: e.response && e.response.data ? e.response.data : e.message});
  }
});

// simple health
app.get('/api/health',(req,res)=>res.json({ok:true, accounts: ACCOUNTS.length}));

// schedule daily cache for all accounts at CRON_HOUR
cron.schedule(`0 ${CRON_HOUR} * * *`, async () => {
  console.log('Running daily update for all accounts at hour', CRON_HOUR);
  for(let i=0;i<ACCOUNTS.length;i++){
    try{
      const d = await fetchUserInsights(ACCOUNTS[i]);
      cache[`insights_${i}`] = {ts: Date.now(), data: d};
    }catch(e){
      console.error('daily update fail for', i, e.message);
    }
  }
});

// serve dashboard
app.get('*', (req,res)=> {
  res.sendFile(path.join(__dirname,'public','index.html'));
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, ()=>console.log('Server running on port', PORT));
