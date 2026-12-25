/* AEGIS - desk app */
(function(){
"use strict";
/* market data now comes from feed.js (AEGIS_FEED), which tries several
   public exchanges in order because a single host can be blocked. */
var NARROW = window.innerWidth < 900;
var state = {st:null, sel:null, tf:"15m", chart:null, series:null,
             posLines:[], live:{}, sort:"alpha", filter:null, limit:(NARROW?12:40), all:false};
var LIVE_BASE = "https://fathy33511.github.io/mizan-trade/";
/* absolute: this copy lives under /a20/, so a relative path would 404 */
var STATE_URL = LIVE_BASE + "state.json";
var $ = function(id){ return document.getElementById(id); };

function fmtP(v){
  if(v===null||v===undefined||!isFinite(v)) return "\u2014";
  var a = Math.abs(v);
  if(a>=1000) return v.toLocaleString("en-US",{maximumFractionDigits:2});
  if(a>=1) return v.toFixed(3);
  if(a>=0.01) return v.toFixed(4);
  if(a>=0.0001) return v.toFixed(6);
  return v.toPrecision(4);
}
function fmtU(v){ return (v>=0?"+":"\u2212")+"$"+Math.abs(v).toFixed(2); }
function cls(v){ return v>0?"up":(v<0?"dn":"dim"); }
function ago(iso){
  var s = Math.max(0,(Date.now()-new Date(iso).getTime())/1000);
  if(s<90) return Math.round(s)+"s ago";
  if(s<5400) return Math.round(s/60)+"m ago";
  if(s<172800) return Math.round(s/3600)+"h ago";
  return Math.round(s/86400)+"d ago";
}

function initChart(){
  var el = $("chart");
  if(!el || typeof LightweightCharts==="undefined") return;
  if(state.chart){ try{ state.chart.remove(); }catch(e){} }
  state.chart = LightweightCharts.createChart(el,{
    width: el.clientWidth||400, height: el.clientHeight||300,
    layout:{background:{color:"#0A0E16"}, textColor:"#7A879C",
            fontFamily:"JetBrains Mono, monospace", fontSize:9},
    grid:{vertLines:{color:"rgba(24,31,44,.6)"}, horzLines:{color:"rgba(24,31,44,.6)"}},
    rightPriceScale:{borderColor:"rgba(24,31,44,.9)", scaleMargins:{top:.1,bottom:.1}},
    timeScale:{borderColor:"rgba(24,31,44,.9)", timeVisible:true, secondsVisible:false},
    crosshair:{mode:0,
      vertLine:{color:"#2AD4EE",width:1,style:2,labelBackgroundColor:"#0E131D"},
      horzLine:{color:"#2AD4EE",width:1,style:2,labelBackgroundColor:"#0E131D"}}
  });
  state.series = state.chart.addCandlestickSeries({
    upColor:"#0FE39B", downColor:"#FF4D6D", borderUpColor:"#0FE39B",
    borderDownColor:"#FF4D6D", wickUpColor:"#0FE39B", wickDownColor:"#FF4D6D"
  });
}

function drawChart(){
  var sym = state.sel || (state.st && state.st.scan && state.st.scan[0] && state.st.scan[0].sym) || "BTCUSDT";
  if(!state.chart) initChart();
  if(!state.chart) return;
  if(!window.AEGIS_FEED){ $("cpx").textContent = "feed error"; return; }
  var iv = state.tf==="1h" ? "1h" : (state.tf==="4h" ? "4h" : "15m");
  AEGIS_FEED.klines(sym, iv, 200)
    .then(function(bars){
      var cs = bars.map(function(b){
        return {time:b.t, open:b.o, high:b.h, low:b.l, close:b.c};
      });
      state.candles = cs;
      state.series.setData(cs);
      state.posLines.forEach(function(l){ try{ state.series.removePriceLine(l); }catch(e){} });
      state.posLines = [];
      var px = cs[cs.length-1].close;
      $("csym").textContent = sym.replace("USDT","")+"/USDT";
      $("cpx").textContent = fmtP(px);
      $("tvlink").href = "https://www.tradingview.com/chart/?symbol=BINANCE:"+sym;
      var p = state.st && state.st.positions && state.st.positions.filter(function(x){return x.sym===sym;})[0];
      if(p){
        function add(price,color,title,style){
          state.posLines.push(state.series.createPriceLine({price:price, color:color,
            lineWidth:2, lineStyle:style||0, axisLabelVisible:true, title:title}));
        }
        add(p.entry,"#2AD4EE",p.dir.toUpperCase(),0);
        add(p.sl,"#FF4D6D","SL",2);
        add(p.tp,"#0FE39B","TP",2);
      }
      if(window.applyDrawings) applyDrawings(cs);
      state.chart.timeScale().fitContent();
    })
    .catch(function(){ $("cpx").textContent = "feed error"; });
}
function agreeBar(r){
  var st = state.st || {};
  var tot = (st.config && st.config.strategies) ? st.config.strategies.length : 10;
  var n = r.agree || 0;
  var col = r.dir === "long" ? "var(--up)" : (r.dir === "short" ? "var(--dn)" : "var(--dim)");
  var cells = "";
  for(var i=0;i<tot;i++) cells += '<i'+(i<n?' style="background:'+col+'"':'')+'></i>';
  return '<div class="ag" style="color:'+col+'"><div class="agb">'+cells+'</div><b>'+n+'/'+tot+'</b></div>';
}

function renderExness(st){
  var box = $("exbody"), meta = $("exmeta");
  if(!box) return;
  var a = st.account || null;
  if(a && a.login){
    meta.innerHTML = '<span style="color:var(--up)">connected</span>';
    box.innerHTML =
      '<div class="exrow"><span class="exk">SERVER</span><span class="exv">'+(a.server||"\u2014")+'</span></div>'+
      '<div class="exrow"><span class="exk">ACCOUNT</span><span class="exv">'+a.login+'</span></div>'+
      '<div class="exrow"><span class="exk">TYPE</span><span class="exv">'+(a.type||"\u2014")+'</span></div>'+
      '<div class="exrow"><span class="exk">BALANCE</span><span class="exv num">'+(a.balance!=null?("$"+Number(a.balance).toFixed(2)):"\u2014")+'</span></div>'+
      (a.synced?('<div class="exnote">updated '+ago(a.synced)+'</div>'):'');
    return;
  }
  var saved = {};
  try{ saved = JSON.parse(localStorage.getItem("aegis_ex")||"{}"); }catch(e){}
  meta.textContent = saved.login ? "saved \u00b7 not linked" : "not connected";
  box.innerHTML =
    '<div class="exf">'+
      '<input id="exserver" placeholder="Server \u00b7 Exness-MT5Trial8" value="'+(saved.server||"")+'">'+
      '<input id="exlogin" inputmode="numeric" placeholder="Account number" value="'+(saved.login||"")+'">'+
      '<button id="exconn">CONNECT</button>'+
    '</div>'+
    '<div class="exnote">'+(saved.login
      ? "محفوظ. الربط النهائي بيتم من الشات \u2014 الباسورد بيجيلك في لينك آمن مش من هنا."
      : "الباسورد بيتبعت في لينك آمن، مش من هنا.")+'</div>';
  var btn = $("exconn");
  if(btn) btn.onclick = function(){
    var sv = ($("exserver").value||"").trim(), lg = ($("exlogin").value||"").trim();
    if(!sv || !lg){ addM("sys","اكتب السيرفر ورقم الحساب الأول."); return; }
    try{ localStorage.setItem("aegis_ex", JSON.stringify({server:sv, login:lg})); }catch(e){}
    addM("sys","حفظت: "+sv+" \u00b7 "+lg+"\nابعتهملي في الشات وأنا أكمّل الربط وأبعتلك لينك الباسورد.");
    openSheet("chatsheet");
    render();
  };
}

function render(){
  var st = state.st; if(!st) return;
  // mark the account to the live price on screen instead of the last engine write,
  // so the headline number moves even when the scheduled engine run is late
  var _unreal = 0;
  (st.positions||[]).forEach(function(p){
    var lv = state.live[p.sym] || p.mark || p.entry;
    var mv = p.dir==="long" ? (lv-p.entry) : (p.entry-lv);
    _unreal += mv * p.qty;
  });
  var eq = (st.equity||0) + _unreal;
  state.unreal = _unreal;
  var start = st.start_equity||1000;
  var pct = ((eq-start)/start)*100;
  var s = st.stats||{};

  $("eq").textContent = "$"+eq.toFixed(2);
  var _ld=$("ldot");
  if(_ld){ _ld.className = "ldot " + (state.isLive === false ? "snap" : "live"); }
  $("tbeq").textContent = "$"+eq.toFixed(2);
  $("pct").textContent = (pct>=0?"+":"")+pct.toFixed(2)+"%";
  $("pct").className = "pill num "+cls(pct);
  $("tbpct").textContent = (pct>=0?"+":"")+pct.toFixed(2)+"%";
  $("tbpct").className = "pill num "+cls(pct);
  $("stats").textContent = (s.trades||0)+" trades \u00b7 "+(s.wins||0)+"W";
  var _tb=$("tbstate"); if(_tb) _tb.textContent = st.updated ? "LIVE \u00b7 "+ago(st.updated) : "LIVE";

  var curve = st.equity_curve||[];
  if(curve.length>1){
    var W = $("spark").clientWidth||240, H = 40;
    var vals = curve.map(function(p){return p.e;});
    var mn = Math.min.apply(null,vals), mx = Math.max.apply(null,vals);
    var rng = (mx-mn)||1;
    var pts = vals.map(function(v,i){
      return ((i/(vals.length-1))*W).toFixed(1)+","+
             (H-((v-mn)/rng)*(H-6)-3).toFixed(1);
    }).join(" ");
    var col = pct>=0 ? "#0FE39B" : "#FF4D6D";
    var fill = pct>=0 ? "rgba(15,227,155,.15)" : "rgba(255,77,109,.15)";
    $("spark").innerHTML =
      '<svg width="'+W+'" height="'+H+'" viewBox="0 0 '+W+' '+H+'" preserveAspectRatio="none" style="display:block">'+
      '<defs><linearGradient id="sg" x1="0" y1="0" x2="0" y2="1">'+
      '<stop offset="0%" stop-color="'+fill+'"/><stop offset="100%" stop-color="rgba(0,0,0,0)"/>'+
      '</linearGradient></defs>'+
      '<polygon points="0,'+H+' '+pts+' '+W+','+H+'" fill="url(#sg)"/>'+
      '<polyline points="'+pts+'" fill="none" stroke="'+col+'" stroke-width="1.7" '+
      'stroke-linejoin="round" vector-effect="non-scaling-stroke"/></svg>';
  }

  var ai = null;
  try{ ai = JSON.parse(localStorage.getItem("aegis_ai")||"null"); }catch(e){}
  var aiOn = !!(ai && ai.provider && ai.provider!=="local" && ai.key);
  var plats = [
    {n:"Binance", s:"market data \u00b7 spot", on:true, v:(st.universe?st.universe.scanned:0)+" pairs"},
    {n:"Exness demo", s:"475026114 \u00b7 MT5 web", on:true, v:"1,627.47"},
    {n:"GitHub", s:"engine host \u00b7 cron */5", on:true, v:(st.runs||0)+" runs"},
    {n:"AI model", s: aiOn ? ai.provider : "built-in", on: aiOn, warn:!aiOn, v: aiOn ? "on" : "local"}
  ];
  $("platforms").innerHTML = plats.map(function(p){
    var dot = p.warn ? "warn" : (p.on ? "on" : "off");
    return '<div class="plat"><span class="pdot '+dot+'"></span>'+
      '<div><div class="pname">'+p.n+'</div><div class="psub">'+p.s+'</div></div>'+
      '<div class="pval '+(p.on?"up":"dim2")+'">'+p.v+'</div></div>';
  }).join("");
  renderExness(st);

  $("platmeta").textContent = plats.filter(function(p){return p.on;}).length+" / "+plats.length;

  var pos = st.positions||[];
  var _ageSrc = st.ledger_local && st.last_bar ? new Date(st.last_bar*1000).toISOString() : st.updated;
  $("posmeta").textContent = pos.length+" / 3" + (_ageSrc ? " \u00b7 "+ago(_ageSrc) : "");
  if(!pos.length){
    $("positions").innerHTML = '<div class="empty">flat \u2014 waiting for a setup</div>';
  } else {
    $("positions").innerHTML = pos.map(function(p){
      var livePx = state.live[p.sym] || p.mark || p.entry;
      var move = p.dir==="long" ? (livePx-p.entry) : (p.entry-livePx);
      var pnl = move*p.qty;
      var r = p.risk ? move/p.risk : 0;
      var w = Math.min(50, Math.abs(r)*50);
      return '<div class="pos">'+
        '<div class="pos-t"><span class="side '+p.dir+'">'+p.dir.toUpperCase()+'</span>'+
        '<span class="psym">'+p.sym.replace("USDT","")+'</span>'+
        '<span class="rg">'+p.regime+'</span>'+
        (p.agree!=null ? '<span class="cagree">'+p.agree+'/'+((st.config&&st.config.strategies)?st.config.strategies.length:10)+'</span>' : '')+
        '<span class="ppnl '+cls(pnl)+'">'+fmtU(pnl)+'</span></div>'+
        '<div class="lv">'+
        '<div><span>ENTRY</span><b>'+fmtP(p.entry)+'</b></div>'+
        '<div><span>NOW</span><b>'+fmtP(livePx)+'</b></div>'+
        '<div><span>STOP</span><b class="dn">'+fmtP(p.sl)+'</b></div>'+
        '<div><span>TARGET</span><b class="up">'+fmtP(p.tp)+'</b></div></div>'+
        '<div class="rbar"><i style="'+(r<0?'right:50%;width:'+w+'%;background:var(--dn)':'left:50%;width:'+w+'%;background:var(--up)')+'"></i></div>'+
        '</div>';
    }).join("");
  }

  var sc = (st.scan||[]).slice();
  var f = state.filter;
  if(f){
    if(f.minAlpha!=null) sc = sc.filter(function(r){return Math.abs(r.alpha)>=f.minAlpha;});
    if(f.minAtr!=null) sc = sc.filter(function(r){return r.atr_pct>=f.minAtr;});
    if(f.onlyPositive) sc = sc.filter(function(r){return r.alpha>0;});
    if(f.regime) sc = sc.filter(function(r){return r.regime===f.regime;});
  }
  var S = {
    alpha: function(a,b){return Math.abs(b.alpha)-Math.abs(a.alpha);},
    change: function(a,b){return b.chg24-a.chg24;},
    atr: function(a,b){return b.atr_pct-a.atr_pct;},
    volume: function(a,b){return (b.qv||0)-(a.qv||0);},
    name: function(a,b){return a.sym.localeCompare(b.sym);}
  };
  sc.sort(S[state.sort]||S.alpha);
  sc = state.all ? sc : sc.slice(0, state.limit);
  var pr = document.getElementById("pairs");
  if(pr){
    pr.innerHTML = (st.scan||[]).slice(0,14).map(function(r){
      var a = r.alpha;
      var dn = r.dir === "long" ? "up" : (r.dir === "short" ? "dn" : "dim");
      var lbl = r.agree!=null ? ((r.dir==="long"?"+":(r.dir==="short"?"-":""))+r.agree) : ((a>0?"+":"")+a.toFixed(0));
      return '<div class="pchip'+(state.sel===r.sym?' on':'')+'" data-sym="'+r.sym+'">'+
        r.sym.replace("USDT","")+'<span class="pc '+dn+'">'+lbl+'</span></div>';
    }).join("");
  }

  $("scanmeta").innerHTML = state.scanNote ? '<span style="color:var(--dn)">'+state.scanNote+'</span>' :
    (st.universe?st.universe.scanned:sc.length)+" scanned"+
    (state.scanLocal ? ' \u00b7 <span style="color:var(--up)">live</span>' : '')+
    (state.all ? ' \u00b7 <span style="color:var(--acc);cursor:pointer" id="scanall">less</span>'
               : ' \u00b7 <span style="color:var(--acc);cursor:pointer" id="scanall">all</span>');
  var sa = document.getElementById("scanall");
  if(sa) sa.onclick = function(){ state.all = !state.all; render(); };
  $("scan").innerHTML = sc.map(function(r){
    var a = r.alpha, w = Math.min(100, Math.abs(a));
    var col = a>0 ? "var(--up)" : "var(--dn)";
    return '<div class="sr'+(state.sel===r.sym?' on':'')+'" data-sym="'+r.sym+'">'+
      '<div><div class="ssym">'+r.sym.replace("USDT","")+'</div>'+
      '<div class="ssub">'+r.regime+' \u00b7 '+fmtP(r.price)+'</div></div>'+
      agreeBar(r)+
      '<div class="num '+(r.chg24>0?"up":(r.chg24<0?"dn":"dim"))+'" style="text-align:right;font-size:10px">'+
      (r.chg24>0?"+":"")+r.chg24.toFixed(2)+'%</div>'+
      '<div class="num dim2" style="text-align:right;font-size:9px">'+r.atr_pct.toFixed(2)+'</div></div>';
  }).join("") || '<div class="empty">nothing passes the filters</div>';

  var tr = (st.closed||[]).slice().reverse().slice(0,40);
  $("trmeta").textContent = (s.trades||0)+" \u00b7 "+(s.pnl>=0?"+":"")+"$"+(s.pnl||0).toFixed(2);
  $("trades").innerHTML = tr.map(function(c){
    return '<div class="tr"><span class="side '+c.dir+'">'+c.dir.toUpperCase()+'</span>'+
      '<span><b>'+c.sym.replace("USDT","")+'</b> <span class="rg">'+c.reason+'</span></span>'+
      '<span class="num '+cls(c.pnl)+'" style="text-align:right;font-weight:700">'+
      fmtU(c.pnl)+'</span></div>';
  }).join("") || '<div class="empty">no trades yet</div>';
}

function tick(){
  var st = state.st;
  if(!window.AEGIS_FEED) return;
  if(!st || !st.positions || !st.positions.length){ return; }
  var syms = st.positions.map(function(p){return p.sym;});
  AEGIS_FEED.prices(syms)
    .then(function(map){
      if(map) Object.keys(map).forEach(function(k){ state.live[k] = +map[k]; });
      render();
    }).catch(function(){});
}

function applyState(st, live){
  if(!st || !st.scan) return false;
  state.st = st;
  state.isLive = live;
  if(!state.sel && st.scan.length) state.sel = st.scan[0].sym;
  render(); drawChart();
  return true;
}

function loadState(){
  fetch(STATE_URL+"?t="+Date.now(),{cache:"no-store"})
    .then(function(r){ return r.ok ? r.json() : null; })
    .then(function(st){
      if(applyState(st, true)) return;
      throw new Error("no state");
    })
    .catch(function(){
      if(state.st) return;                     // keep what we already show
      fetch("./state.json",{cache:"no-store"}) // snapshot baked into the app
        .then(function(r){ return r.ok ? r.json() : null; })
        .then(function(st){ applyState(st, false); })
        .catch(function(){});
    });
}

window.__aegisState = function(){ return state.st; };

window.AEGIS = {
  findPair: function(q){
    var st = state.st;
    var want = String(q||"").toUpperCase().replace("/USDT","");
    if(st && st.scan){
      var hit = st.scan.filter(function(r){ return r.sym.replace("USDT","")===want; })[0];
      if(hit) return hit.sym;
    }
    if(want==="XAU"||want==="GOLD") return "PAXGUSDT";
    return want.indexOf("USDT")>=0 ? want : want+"USDT";
  },
  select: function(sym){ state.sel = sym; render(); drawChart(); },
  setTf: function(v){ state.tf = v;
    Array.prototype.forEach.call(document.querySelectorAll(".tf"),function(x){
      if(x.dataset.tf) x.classList.toggle("on", x.dataset.tf===v);
    });
    drawChart(); },
  setSort: function(v){ state.sort = v; render(); },
  setFilter: function(f){ state.filter = f; render(); },
  setLimit: function(n){ state.limit = n||40; render(); },
  tab: function(v){
    if(v==="chat"){ var c=document.getElementById("chatsheet"); if(c) c.classList.add("open"); return; }
    if(window.AEGIS.showView) window.AEGIS.showView(v);
  },
  applyScan: function(rows){
    if(!rows || !rows.length) return;
    if(!state.st) return;
    state.st.scan = rows;
    state.scanLocal = true;
    state.scanAt = Date.now();
    render();
  },
  refresh: loadState,
  refreshView: function(){ render(); },
  draw: function(d){
    if(!d || !d.type) return "nothing to draw";
    if(d.type==="clear"){ state.drawings = []; drawChart(); return "drawings cleared"; }
    if(d.type==="sr"){
      var sw2 = swing(40);
      if(!sw2) return "no candles yet";
      state.drawings.push({type:"level", price:sw2.high, color:"#FF4D6D", label:"RES"});
      state.drawings.push({type:"level", price:sw2.low,  color:"#0FE39B", label:"SUP"});
      drawChart(); return "support and resistance drawn";
    }
    if(d.type==="fib" && (d.high==null || d.low==null)){
      var sw = swing(d.win||60);
      if(!sw) return "no candles yet";
      d.high = sw.high; d.low = sw.low;
    }
    state.drawings.push(d);
    drawChart();
    return "drew "+d.type;
  },
  clearDrawings: function(){ state.drawings = []; drawChart(); return "drawings cleared"; },
  snapshot: function(){
    var st = state.st; if(!st) return {};
    var eq = st.equity_now!=null ? st.equity_now : st.equity;
    var start = st.start_equity||1000;
    var s = st.stats||{};
    return {
      equity: eq.toFixed(2), pct: +(((eq-start)/start)*100).toFixed(2),
      openCount: (st.positions||[]).length, trades: s.trades||0, wins: s.wins||0,
      tf: state.tf, sort: state.sort, sel: state.sel,
      positions: (st.positions||[]).map(function(p){
        return {sym:p.sym, dir:p.dir, entry:+p.entry.toFixed(6), sl:+p.sl.toFixed(6),
                tp:+p.tp.toFixed(6), r:p.r, upnl:p.upnl, regime:p.regime};
      }),
      scan: (st.scan||[]).slice(0,30)
    };
  },
  explain: function(sym){
    var st = state.st; if(!st) return "no data yet.";
    var key = sym || state.sel;
    var r = (st.scan||[]).filter(function(x){ return x.sym===key; })[0];
    if(!r) return "that pair is not in the scan.";
    var parts = r.parts||{};
    var names = {kalman:"momentum (Kalman)", zscore:"stretch (Z-Score)",
                 flow:"real buy flow", efficiency:"move quality (Kaufman)"};
    var order = Object.keys(parts).sort(function(a,b){
      return Math.abs(parts[b])-Math.abs(parts[a]);
    });
    return r.sym.replace("USDT","")+" \u00b7 alpha "+(r.alpha>0?"+":"")+r.alpha+" \u00b7 "+r.regime+"\n"+
      order.map(function(k){ return names[k]+": "+(parts[k]>0?"+":"")+parts[k]; }).join("\n")+
      "\n\na trade opens at \u00b135.";
  }
};

document.addEventListener("click", function(e){
  var chip = e.target.closest(".pchip");
  if(chip && chip.dataset.sym){ state.sel = chip.dataset.sym; render(); drawChart(); return; }
  var row = e.target.closest(".sr");
  if(row && row.dataset.sym){ state.sel = row.dataset.sym; render(); drawChart(); return; }
  var tf = e.target.closest(".tf");
  if(tf && tf.dataset.tf){
    state.tf = tf.dataset.tf;
    Array.prototype.forEach.call(document.querySelectorAll(".tf"),function(x){
      if(x.dataset.tf) x.classList.toggle("on", x===tf);
    });
    drawChart();
  }
});

function openSheet(id){ var el=document.getElementById(id); if(el) el.classList.add("open"); }
function closeSheet(id){ var el=document.getElementById(id); if(el) el.classList.remove("open"); }
(function(){
  function wire(id, fn){ var e=document.getElementById(id); if(e) e.onclick=fn; }
  wire("fab", function(){ openSheet("chatsheet"); });
  wire("chatclose", function(){ closeSheet("chatsheet"); });
  function showView(v){
    Array.prototype.forEach.call(document.querySelectorAll(".view"),function(el){
      el.classList.toggle("on", el.id === "view-"+v);
    });
    Array.prototype.forEach.call(document.querySelectorAll(".tab"),function(b){
      b.classList.toggle("on", b.dataset.view === v);
    });
    state.view = v;
    if(v === "chart"){
      setTimeout(function(){
        if(state.chart){
          state.chart.applyOptions({width: $("chart").clientWidth, height: $("chart").clientHeight || 380});
          state.chart.timeScale().fitContent();
        }
        drawChart();
      }, 30);
    }
    window.scrollTo({top:0});
  }
  window.AEGIS.showView = showView;
  Array.prototype.forEach.call(document.querySelectorAll(".tab"),function(b){
    b.onclick = function(){ showView(b.dataset.view); };
  });
  ["chatsheet"].forEach(function(id){
    var el = document.getElementById(id);
    if(el) el.onclick = function(ev){ if(ev.target===el) closeSheet(id); };
  });
})();

window.addEventListener("resize", function(){
  if(state.chart){ state.chart.applyOptions({width: $("chart").clientWidth}); }
});

initChart();
/* ---- feed status: which source is serving, and a loud banner when none is ---- */
function feedUI(label, down){
  var tag = $("tbfeed");
  if(tag){
    if(label){ tag.textContent = "FEED "+label; tag.className = "pill num up"; }
    else { tag.textContent = "FEED \u2014"; tag.className = "pill num dn"; }
  }
  var b = $("feedbar");
  if(!b) return;
  if(down){
    b.innerHTML = "NO PRICE FEED \u2014 \u0645\u0641\u064a\u0634 \u0645\u0635\u062f\u0631 \u0623\u0633\u0639\u0627\u0631 \u0634\u063a\u0627\u0644 \u0645\u0646 \u0634\u0628\u0643\u062a\u0643<br>"+down;
    b.className = "feedbar on";
  } else {
    b.className = "feedbar"; b.textContent = "";
  }
}
if(window.AEGIS_FEED) AEGIS_FEED.onChange(feedUI);

window.AEGIS = window.AEGIS || {};
window.AEGIS.scanNote = function(msg){ state.scanNote = msg || null; render(); };

loadState();
setInterval(tick, 15000);
setInterval(loadState, 60000);

/* ================= drawing layer ================= */
window.applyDrawings = applyDrawings;
state.drawings = [];
state.drawSeries = [];

function clearDrawings(){
  state.drawSeries.forEach(function(s){ try{ state.chart.removeSeries(s); }catch(e){} });
  state.drawSeries = [];
  if(state.series){ try{ state.series.setMarkers([]); }catch(e){} }
}

function applyDrawings(cs){
  if(!state.chart || !state.series || !cs || cs.length<10) return;
  clearDrawings();
  var last = cs[cs.length-1];
  var n = cs.length;
  function tAt(i){ var k = Math.max(0, Math.min(n-1, i)); return cs[k].time; }

  state.drawings.forEach(function(d){
    if(d.type==="level" && isFinite(d.price)){
      state.drawSeries.push(state.series.createPriceLine({
        price:d.price, color:d.color||"#2AD4EE", lineWidth:2, lineStyle:0,
        axisLabelVisible:true, title:d.label||"" }));
      return;
    }
    if(d.type==="fib"){
      var hi = d.high, lo = d.low;
      var span = Math.abs(hi-lo);
      if(!isFinite(hi)||!isFinite(lo)||span<=0) return;
      var up = hi > lo;
      [0,0.236,0.382,0.5,0.618,0.786,1].forEach(function(r){
        var price = up ? hi - span*r : lo + span*r;
        var col = (r===0||r===1) ? "#7A879C" : (Math.abs(r-0.618)<0.001 ? "#F5B83D" : "#A78BFA");
        state.drawSeries.push(state.series.createPriceLine({
          price:price, color:col, lineWidth:1, lineStyle:2,
          axisLabelVisible:true, title:"FIB "+(r*100).toFixed(1)+"%" }));
      });
      return;
    }
    if(d.type==="line"){
      var i1 = (d.i1!=null)? d.i1 : -40, i2 = (d.i2!=null)? d.i2 : 0;
      var s = state.chart.addLineSeries({
        color:d.color||"#2AD4EE", lineWidth:2, priceLineVisible:false, lastValueVisible:false });
      s.setData([{time:tAt(n-1+i1), value:d.p1}, {time:tAt(n-1+i2), value:d.p2}]);
      state.drawSeries.push(s);
      return;
    }
  });

  var marks = state.drawings.filter(function(d){ return d.type==="marker"; }).map(function(d){
    return {time:tAt(n-1+(d.i!=null?d.i:0)), position:d.position||"aboveBar",
            color:d.color||"#2AD4EE", shape:d.shape||"circle", text:d.text||""};
  });
  if(marks.length) state.series.setMarkers(marks);
}

function swing(win){
  var cs = state.candles || [];
  var s = cs.slice(-(win||60));
  if(!s.length) return null;
  var hi = -Infinity, lo = Infinity;
  s.forEach(function(c){ if(c.high>hi) hi=c.high; if(c.low<lo) lo=c.low; });
  return {high:hi, low:lo};
}

})();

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
  d.dir = "auto";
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
  if(t==="draw"){ return api.draw ? api.draw(a.drawing||a) : ""; }
  if(t==="draw_fib"){ return api.draw ? api.draw({type:"fib", win:a.win||60}) : ""; }
  if(t==="draw_level"){ return api.draw ? api.draw({type:"level", price:Number(a.price), label:a.label||"", color:a.color}) : ""; }
  if(t==="draw_line"){ return api.draw ? api.draw({type:"line", p1:Number(a.p1), p2:Number(a.p2), i1:a.i1, i2:a.i2}) : ""; }
  if(t==="draw_sr"){ return api.draw ? api.draw({type:"sr"}) : ""; }
  if(t==="clear_drawings"){ return api.clearDrawings ? api.clearDrawings() : ""; }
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
  if(says(["امسح","مسح","شيل الرسم","clear"])){
    return api.clearDrawings ? api.clearDrawings() : "cleared";
  }
  if(says(["فيبوناتشي","فيبو","fib","fibonacci"])){
    return api.draw ? api.draw({type:"fib"}) : "";
  }
  if(says(["دعم ومقاومة","دعم ومقاومه","support","resistance"])){
    return api.draw ? api.draw({type:"sr"}) : "";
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
  '{"type":"draw_fib"}\n'+
  '{"type":"draw_level","price":49200,"label":"RES"}\n'+
  '{"type":"draw_line","p1":48000,"p2":49500,"i1":-40,"i2":0}\n'+
  '{"type":"draw_sr"}\n'+
  '{"type":"clear_drawings"}\n'+
  '{"type":"status"}\n\n'+
  "RULES: you can DRAW on the chart - fibonacci (draw_fib), horizontal levels (draw_level), trend lines (draw_line with prices and bar offsets i1/i2), auto support and resistance (draw_sr), and clear_drawings. When the user asks for a drawing, do it. Map the request to the right action and do it. Never invent prices, use STATE. "+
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
