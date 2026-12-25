<script>
(function(){
"use strict";
var $ = function(id){return document.getElementById(id);};
var PRESETS = {
  gemini:{url:"",model:"gemini-2.5-flash"},
  groq:{url:"https://api.groq.com/openai/v1/chat/completions",model:"openai/gpt-oss-120b"},
  openrouter:{url:"https://openrouter.ai/api/v1/chat/completions",model:"openai/gpt-4o-mini"},
  deepseek:{url:"https://api.deepseek.com/v1/chat/completions",model:"deepseek-chat"},
  openai:{url:"https://api.openai.com/v1/chat/completions",model:"gpt-4o-mini"},
  local:{url:"",model:""}
};
var cfg = {provider:"local", key:"", model:"", url:""};
try{ var s0 = JSON.parse(localStorage.getItem("aegis_ai")||"null"); if(s0) cfg = Object.assign(cfg,s0); }catch(e){}
var A = function(){ return window.AEGIS || {}; };

function addM(cls, txt){
  var d = document.createElement("div");
  d.className = "m "+cls;
  d.textContent = txt;
  $("msgs").appendChild(d);
  $("msgs").scrollTop = $("msgs").scrollHeight;
  return d;
}

function runAction(a){
  var api = A();
  if(!a || !a.type) return "";
  var t = String(a.type).toLowerCase();
  if(t==="select_pair"||t==="pair"){
    var q = String(a.pair||a.value||"").toUpperCase().replace("/USDT","").replace("USDT","");
    var sym = api.findPair? api.findPair(q) : null;
    if(sym){ api.select(sym); return "pair="+q; }
    return "";
  }
  if(t==="set_tf"||t==="timeframe"){
    var v = String(a.value||a.tf||"").toLowerCase();
    if(["15m","1h","4h"].indexOf(v)>=0){ api.setTf(v); return "tf="+v; }
    return "";
  }
  if(t==="sort"){
    var sv = String(a.value||a.by||"").toLowerCase();
    if(["alpha","change","atr","volume","name"].indexOf(sv)>=0){ api.setSort(sv); return "sort="+sv; }
    return "";
  }
  if(t==="filter"){
    api.setFilter({minAlpha:a.minAlpha,minAtr:a.minAtr,maxAtr:a.maxAtr,
                   onlyPositive:a.onlyPositive,regime:a.regime});
    return "filter applied";
  }
  if(t==="clear_filter"){ api.setFilter(null); return "filters cleared"; }
  if(t==="limit"){ api.setLimit(Number(a.value)||25); return "limit="+(Number(a.value)||25); }
  if(t==="tab"){
    var tv = String(a.value||"").toLowerCase();
    if(["desk","scan","trades"].indexOf(tv)>=0){ api.tab(tv); return "tab="+tv; }
    return "";
  }
  if(t==="refresh"){ api.refresh(); return "refreshed"; }
  if(t==="status"){ return JSON.stringify(api.snapshot? api.snapshot():{}); }
  if(t==="explain"){ return api.explain? api.explain(a.pair?String(a.pair).toUpperCase():null) : ""; }
  return "";
}

function localReply(q){
  var api = A();
  var st = api.snapshot? api.snapshot(): {};
  var ql = String(q||"").toLowerCase();
  function says(arr){ for(var i=0;i<arr.length;i++){ if(ql.indexOf(arr[i])>=0) return true; } return false; }

  if(says(["أقوى","اقوي","فرصة","best","top","أفضل","افضل"])){
    var sc = (st.scan||[]).slice().sort(function(a,b){return Math.abs(b.alpha)-Math.abs(a.alpha);});
    var t = sc[0];
    if(!t) return "مفيش فحص لسه.";
    api.select(t.sym);
    return "أقوى إشارة: "+t.sym.replace("USDT","")+" بـ alpha "+(t.alpha>0?"+":"")+t.alpha+
      " ("+t.regime+"). فتحته على الشارت.";
  }
  if(says(["وضعي","حالتي","status","رصيدي","equity"])){
    return "الرصيد $"+st.equity+" · "+(st.pct>=0?"+":"")+st.pct+"% · "+
      (st.openCount||0)+" صفقة مفتوحة · "+(st.trades||0)+" مقفولة ("+(st.wins||0)+" كسبوا).";
  }
  if(says(["صفقات","positions","المفتوح"])){
    if(!(st.positions||[]).length) return "مفيش صفقات مفتوحة دلوقتي — المحرك مستني إشارة.";
    return (st.positions||[]).map(function(p){
      return p.dir.toUpperCase()+" "+p.sym.replace("USDT","")+" @ "+p.entry;
    }).join("\n");
  }
  if(says(["ليه","لماذا","why","فسر","اشرح"])){
    return api.explain? api.explain(null) : "";
  }
  if(says(["ذهب","gold","xau"])){ api.select("PAXGUSDT"); return "فتحت الذهب."; }
  if(says(["بتكوين","btc","بيتكوين"])){ api.select("BTCUSDT"); return "فتحت BTC."; }
  if(says(["سكان","scan","فحص"])){ api.tab("scan"); return "دي قايمة الفحص."; }
  if(says(["سجل","trades","المقفول"])){ api.tab("trades"); return "دي الصفقات المقفولة."; }
  return "بفهم أوامر زي: «افتح BTC» · «خلي الفريم ساعة» · «أقوى فرصة» · «إيه وضعي» · «ليه الأرقام كده». "+
         "وحط مفتاح API من الاعدادات عشان أبقى أذكى.";
}

function systemPrompt(){
  var st = A().snapshot? A().snapshot(): {};
  return "You are AEGIS, the control brain of a trading dashboard. You have FULL CONTROL of the view through JSON actions.\n"+
  "STATE: "+JSON.stringify({equity:st.equity,pct:st.pct,open:st.positions,top:(st.scan||[]).slice(0,8),tf:st.tf,sort:st.sort})+"\n\n"+
  "Reply with STRICT JSON only:\n"+
  '{"reply":"short answer in the user language (Arabic if they wrote Arabic)","actions":[]}\n\n'+
  "ACTIONS:\n"+
  '{"type":"select_pair","pair":"BTC"}\n'+
  '{"type":"set_tf","value":"15m|1h|4h"}\n'+
  '{"type":"sort","value":"alpha|change|atr|volume|name"}\n'+
  '{"type":"filter","minAlpha":35,"minAtr":0.15,"onlyPositive":true,"regime":"TREND"}\n'+
  '{"type":"clear_filter"}\n'+
  '{"type":"limit","value":25}\n'+
  '{"type":"tab","value":"desk|scan|trades"}\n'+
  '{"type":"refresh"}\n'+
  '{"type":"explain","pair":"BTC"}\n'+
  '{"type":"status"}\n\n'+
  "RULES: map the request to the right action and do it. Never invent prices, use STATE. "+
  "Keep reply to one or two short sentences.";
}

async function askRemote(q){
  var p = cfg.provider, sys = systemPrompt(), raw = "";
  if(p==="gemini"){
    var model = (cfg.model||PRESETS.gemini.model).trim();
    var r = await fetch("https://generativelanguage.googleapis.com/v1beta/models/"+
      encodeURIComponent(model)+":generateContent?key="+encodeURIComponent(cfg.key),{
      method:"POST", headers:{"Content-Type":"application/json"},
      body:JSON.stringify({contents:[{role:"user",parts:[{text:sys+"\n\nUser: "+q}]}]})});
    var d = await r.json();
    if(d.error) throw new Error((d.error.status||"error")+": "+(d.error.message||"").slice(0,140));
    var cand = (d.candidates||[])[0]||{};
    raw = (cand.content&&cand.content.parts&&cand.content.parts[0])? cand.content.parts[0].text : "";
  } else {
    var url = cfg.url || PRESETS[p].url;
    var r2 = await fetch(url,{method:"POST",
      headers:{"Content-Type":"application/json",Authorization:"Bearer "+cfg.key},
      body:JSON.stringify({model:cfg.model||PRESETS[p].model,
        messages:[{role:"system",content:sys},{role:"user",content:q}]})});
    var d2 = await r2.json();
    if(d2.error) throw new Error((d2.error.code||d2.error.type||"error")+": "+(d2.error.message||"").slice(0,140));
    var ch = (d2.choices||[])[0]||{};
    raw = (ch.message&&ch.message.content)||"";
  }
  var parsed = JSON.parse(String(raw).replace(/```json|```/g,"").trim());
  var done = (parsed.actions||[]).map(runAction).filter(Boolean);
  return (parsed.reply||"Done.") + (done.length? "\n("+done.join(", ")+")" : "");
}

async function send(q){
  q = String(q||"").trim();
  if(!q) return;
  addM("me", q);
  $("qs").style.display = "none";
  var thinking = addM("sys","…");
  try{
    if(cfg.provider!=="local" && cfg.key){
      var out = await askRemote(q);
      thinking.remove(); addM("ai", out);
    } else {
      thinking.remove(); addM("ai", localReply(q));
    }
  }catch(err){
    thinking.remove();
    addM("ai","مش قادر أوصل للنموذج: "+err.message+"\nهردّ بالمحرك المحلي.");
    addM("ai", localReply(q));
  }
}

$("fab").onclick = function(){ $("sheet").classList.add("open"); };
$("close").onclick = function(){ $("sheet").classList.remove("open"); };
$("sheet").onclick = function(e){ if(e.target===$("sheet")) $("sheet").classList.remove("open"); };
$("cform").onsubmit = function(e){ e.preventDefault(); var v=$("cin").value; $("cin").value=""; send(v); };
$("qs").onclick = function(e){ var b=e.target.closest("button"); if(b) send(b.dataset.q); };
$("cfgbtn").onclick = function(){ $("cfg").classList.toggle("open"); };
$("cprov").onchange = function(){
  var p = $("cprov").value, pre = PRESETS[p]||{};
  $("cmodel").value = pre.model||"";
  $("curl").value = pre.url||"";
};
$("cprov").value = cfg.provider||"local";
$("ckey").value = cfg.key||"";
$("cmodel").value = cfg.model||(PRESETS[cfg.provider||"local"].model||"");
$("curl").value = cfg.url||(PRESETS[cfg.provider||"local"].url||"");
$("csave").onclick = function(){
  cfg = {provider:$("cprov").value, key:$("ckey").value.trim(),
         model:$("cmodel").value.trim(), url:$("curl").value.trim()};
  try{ localStorage.setItem("aegis_ai", JSON.stringify(cfg)); }catch(e){}
  $("cfg").classList.remove("open");
  addM("sys", (cfg.provider==="local"||!cfg.key) ? "المحرك المحلي شغال." : "اتوصل "+cfg.provider+".");
};
addM("ai","أنا AEGIS. أقدر أفتح أي زوج، أغيّر الفريم، أرتّب الفحص، وأوضّح أي رقم على الشاشة.\n"+
  "اسأل بالعربي عادي، أو حط مفتاح API من الاعدادات عشان أبقى أذكى.");
})();
</script>
