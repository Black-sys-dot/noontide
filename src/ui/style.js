/** All UI CSS (injected once by ui.js). Bleached Myth palette: chalk #F4EFE2, paper #E9E2CF, ink #2B2A26, brass #8A7447, rust #A8651F, saffron #E8B923 (the ONLY saturated accent). */
export const CSS = `
:root{
  --chalk:#f4efe2;--paper:#e9e2cf;--paper2:#d9cfb0;--paper3:#c9bd98;
  --ink:#2b2a26;--ink2:#4a463c;--ink3:#6b6352;--brass:#8a7447;--brass2:#b59a5a;
  --rust:#a8651f;--saffron:#e8b923;--cold:#2f3a45;--leather:#3b3022;
  --serif:"Cormorant Garamond","Iowan Old Style","Palatino Linotype","Book Antiqua",Georgia,serif;
  --hand:"Cormorant Garamond","URW Chancery L","Apple Chancery",Georgia,serif;
  --mono:"Courier Prime","Courier New",ui-monospace,monospace;
  --grain:url("data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='220' height='220'><filter id='n'><feTurbulence type='fractalNoise' baseFrequency='.85' numOctaves='3' seed='4'/><feColorMatrix values='0 0 0 0 .32  0 0 0 0 .25  0 0 0 0 .14  0 0 0 .20 0'/></filter><rect width='100%' height='100%' filter='url(%23n)'/></svg>");
  --laid:repeating-linear-gradient(180deg,rgba(138,116,71,.04) 0 1px,transparent 1px 28px);
}
/* player module's own compass panel is replaced by our ribbon */
#nt-compass{display:none!important}
#hud{font-family:var(--serif);color:var(--ink);z-index:40;transition:opacity .45s ease;-webkit-font-smoothing:antialiased;text-rendering:optimizeLegibility}
#hud.off{opacity:0}
#hud *{box-sizing:border-box}
.u-plate{
  background:var(--grain),linear-gradient(180deg,rgba(244,239,226,.96),rgba(221,211,180,.95));
  border:1px solid var(--brass);
  box-shadow:0 0 0 1px rgba(244,239,226,.65) inset,0 0 0 2px rgba(233,226,207,.55),0 0 0 3px rgba(138,116,71,.65),0 4px 14px rgba(28,22,10,.32);
  border-radius:2px;
}

/* sun dial */
#u-dial{position:absolute;left:22px;top:18px;width:222px;padding:8px 10px 7px;text-align:center;transition:border-color .35s ease,box-shadow .35s ease}
#u-dial[data-band="dread"]{border-color:var(--rust);box-shadow:0 0 0 1px rgba(244,239,226,.65) inset,0 0 0 2px rgba(233,226,207,.55),0 0 0 3px rgba(168,101,31,.72),0 4px 14px rgba(28,22,10,.36)}
#u-dial[data-band="zenith"]{border-color:var(--saffron);box-shadow:0 0 0 1px rgba(244,239,226,.75) inset,0 0 0 2px rgba(233,226,207,.6),0 0 0 3px rgba(232,185,35,.85),0 4px 18px rgba(45,34,10,.38)}
#u-dial svg{display:block;width:100%;height:auto;overflow:visible}
#u-dial .ln{display:flex;justify-content:space-between;align-items:baseline;font:600 12px/1.2 var(--serif);letter-spacing:.16em;text-transform:uppercase;color:var(--ink2);margin-top:3px;padding-top:3px;border-top:1px solid rgba(138,116,71,.38)}
#u-dial .band{font-weight:700;color:var(--ink)}
#u-dial[data-band="dread"] .band{color:var(--rust)}
#u-dial[data-band="zenith"] .band{color:var(--ink);text-shadow:0 0 8px rgba(232,185,35,.65)}

/* compass ribbon */
#u-comp{position:absolute;left:50%;top:14px;transform:translateX(-50%);width:min(540px,50vw);height:36px;padding:0;overflow:hidden}
#u-comp:before{content:"";position:absolute;left:10px;right:10px;top:2px;height:1px;background:rgba(138,116,71,.35);pointer-events:none}
#u-comp canvas{display:block;width:100%;height:100%}
#u-comp .sub{position:absolute;left:0;right:0;top:100%}
#u-compinfo{
  position:absolute;left:50%;top:55px;transform:translateX(-50%);
  font:400 11.5px/1.3 var(--mono);font-variant-numeric:tabular-nums;letter-spacing:.07em;
  color:var(--ink);background:rgba(244,239,226,.92);padding:3px 11px;
  border:1px solid var(--brass);box-shadow:0 2px 8px rgba(28,22,10,.22);border-radius:2px;
  opacity:0;transition:opacity .28s ease;white-space:nowrap
}
#u-compinfo.on{opacity:1}

/* ammo */
#u-ammo{position:absolute;right:22px;bottom:22px;min-width:192px;padding:10px 14px 9px;text-align:right;transition:opacity .35s ease}
#u-ammo.off{opacity:0}
#u-ammo .wp{font:700 12px/1 var(--serif);letter-spacing:.22em;text-transform:uppercase;color:var(--ink2);margin-bottom:4px}
#u-ammo .mag{font:700 38px/.95 var(--serif);font-variant-numeric:tabular-nums lining-nums;letter-spacing:.02em;color:var(--ink)}
#u-ammo .mag small{font:500 14px var(--serif);color:var(--ink2);margin-left:6px}
#u-ammo .pips{display:flex;gap:3.5px;justify-content:flex-end;margin:7px 0 4px;min-height:11px}
#u-ammo .pips i{width:7px;height:12px;border:1px solid var(--ink);border-radius:2px 2px 1px 1px;background:linear-gradient(180deg,var(--brass2),var(--ink) 70%);box-shadow:0 1px 0 rgba(244,239,226,.45) inset}
#u-ammo .pips i.e{background:transparent;opacity:.38;box-shadow:none}
#u-ammo .chg{height:5px;border:1px solid var(--ink);border-radius:2px;margin-top:6px;position:relative;overflow:hidden;background:rgba(43,42,38,.08)}
#u-ammo .chg b{position:absolute;left:0;top:0;bottom:0;background:var(--ink);width:0;transition:width .08s linear}
#u-ammo .chg b.full{background:var(--saffron);box-shadow:0 0 0 1px var(--ink) inset}
#u-ammo .ex{font:italic 500 12.5px/1.35 var(--serif);color:var(--ink2);letter-spacing:.05em;margin-top:6px;padding-top:4px;border-top:1px dotted rgba(138,116,71,.5)}
#u-ammo .rl{height:2px;background:var(--rust);width:0;margin-top:4px;transition:none}

/* vitals */
#u-vit{position:absolute;left:22px;bottom:22px;width:168px;pointer-events:none}
#u-vit .r{height:8px;margin-top:9px;position:relative;opacity:0;transition:opacity .5s ease}
#u-vit .r.on{opacity:.94}
#u-vit .r span{position:absolute;left:0;right:0;top:3.5px;height:1px;background:rgba(43,42,38,.36)}
#u-vit .r b{position:absolute;left:0;top:1px;height:6px;background:var(--ink);border-radius:1px;min-width:0;box-shadow:0 0 0 1px rgba(244,239,226,.55)}
#u-vit .r em{position:absolute;left:0;top:-13px;font:700 10px/1 var(--serif);letter-spacing:.18em;color:var(--ink2);font-style:normal;text-transform:uppercase;text-shadow:0 0 6px rgba(244,239,226,.95)}
#u-vit .r.hp b{background:linear-gradient(90deg,var(--rust),var(--ink))}
#u-vit .r.dread b{background:linear-gradient(90deg,var(--ink2),var(--saffron))}
#u-vit .r i{position:absolute;top:0;width:1px;height:8px;background:var(--ink);opacity:.5}

/* crosshair */
#u-cross{position:absolute;left:50%;top:50%;width:0;height:0}
#u-cross i{position:absolute;background:var(--ink);box-shadow:0 0 0 1px rgba(244,239,226,.85);transition:opacity .15s}
#u-cross .t,#u-cross .b{width:2px;height:8px;left:-1px}
#u-cross .l,#u-cross .r{height:2px;width:8px;top:-1px}
#u-cross .dot{width:4px;height:4px;left:-2px;top:-2px;border-radius:50%}
#u-cross.ads .dot{background:var(--saffron);box-shadow:0 0 0 1px var(--ink);width:5px;height:5px;left:-2.5px;top:-2.5px}
#u-cross.idle i:not(.dot){opacity:0}
#u-cross.idle .dot{opacity:.82;width:3px;height:3px;left:-1.5px;top:-1.5px}
#u-cross.off{display:none}
#u-cross svg{position:absolute;left:-18px;top:-18px;width:36px;height:36px;overflow:visible}
#u-cross .hit{position:absolute;left:-12px;top:-12px;width:24px;height:24px;opacity:0;transform:rotate(45deg)}
#u-cross .hit:before,#u-cross .hit:after{content:"";position:absolute;background:var(--ink);box-shadow:0 0 0 1px var(--chalk)}
#u-cross .hit:before{left:11px;top:0;width:2px;height:24px}#u-cross .hit:after{top:11px;left:0;height:2px;width:24px}

/* prompt */
#u-prompt{position:absolute;left:50%;top:60%;transform:translate(-50%,0);padding:7px 18px 7px 11px;display:flex;gap:11px;align-items:center;font:600 17px/1.2 var(--serif);letter-spacing:.03em;opacity:0;transition:opacity .2s ease}
#u-prompt.on{opacity:1}
#u-prompt kbd{font:700 12.5px/1 var(--mono);min-width:25px;text-align:center;padding:5px 6px 4px;border:1px solid var(--ink);border-radius:2px;background:var(--chalk);box-shadow:0 2px 0 var(--ink)}

/* toasts */
#u-toasts{position:absolute;left:50%;top:82px;transform:translateX(-50%);width:min(540px,80vw);display:flex;flex-direction:column;align-items:center;gap:7px}
.u-toast{font:italic 500 17.5px/1.35 var(--serif);padding:8px 20px;text-align:center;animation:u-in .35s ease-out;transition:opacity .7s,transform .7s;max-width:100%}
.u-toast.out{opacity:0;transform:translateY(-6px)}
.u-toast.yellow{border-color:var(--saffron);box-shadow:0 0 0 2px rgba(244,239,226,.6),0 0 0 3px var(--saffron),0 4px 14px rgba(30,24,10,.35)}
@keyframes u-in{from{opacity:0;transform:translateY(-8px)}to{opacity:1;transform:none}}

/* subtitles */
#u-subs{position:absolute;left:50%;bottom:11%;transform:translateX(-50%);width:min(780px,86vw);display:flex;flex-direction:column;align-items:center;gap:7px}
.u-sub{
  text-align:center;font:500 21px/1.4 var(--serif);color:var(--ink);
  padding:8px 26px 9px;
  background:radial-gradient(ellipse at center,rgba(244,239,226,.94),rgba(233,226,207,.86) 72%,rgba(233,226,207,0));
  border-radius:40px;transition:opacity .6s;animation:u-in .3s ease-out;
  text-shadow:0 0 8px rgba(244,239,226,.95)
}
.u-sub.out{opacity:0}
.u-sub b{display:block;font:700 11.5px/1 var(--serif);letter-spacing:.32em;text-transform:uppercase;color:var(--rust);margin-bottom:4px}

/* hints / debug */
#u-hint{position:absolute;left:50%;bottom:4%;transform:translateX(-50%);font:500 14.5px/1.5 var(--serif);letter-spacing:.05em;color:var(--ink);text-align:center;padding:7px 16px;opacity:0;transition:opacity 1s;max-width:82vw}
#u-hint.on{opacity:.95}
#u-hint kbd,.u-kbd{font:700 11px/1 var(--mono);padding:2px 6px 2px;border:1px solid var(--ink);border-radius:2px;background:var(--chalk);box-shadow:0 1px 0 rgba(43,42,38,.55);margin:0 2px}
#u-dbg{position:absolute;right:12px;top:10px;max-width:62vw;text-align:right;font:400 11px/1.4 var(--mono);font-variant-numeric:tabular-nums;color:var(--ink);background:rgba(244,239,226,.88);border:1px solid rgba(138,116,71,.5);padding:3px 8px;border-radius:2px}

/* ===== screens ===== */
#u-screens{position:fixed;inset:0;z-index:70;pointer-events:none;font-family:var(--serif);color:var(--ink);-webkit-font-smoothing:antialiased;text-rendering:optimizeLegibility}
#u-screens *{box-sizing:border-box}
#u-screens ::-webkit-scrollbar{width:7px;height:7px}
#u-screens ::-webkit-scrollbar-track{background:rgba(138,116,71,.1)}
#u-screens ::-webkit-scrollbar-thumb{background:rgba(138,116,71,.48);border-radius:2px}
#u-screens ::-webkit-scrollbar-thumb:hover{background:var(--brass)}
.u-scr{position:absolute;inset:0;pointer-events:auto;display:flex;align-items:center;justify-content:center;animation:u-fade .25s ease-out;user-select:none}
.u-scr.closing{opacity:0;transition:opacity .18s ease}
@keyframes u-fade{from{opacity:0}to{opacity:1}}
.u-veil{background:radial-gradient(ellipse at 50% 45%,rgba(34,27,14,.36),rgba(16,12,6,.8));backdrop-filter:blur(2px) saturate(.88);-webkit-backdrop-filter:blur(2px) saturate(.88)}

/* buttons */
.u-btn{
  font:700 15.5px/1 var(--serif);letter-spacing:.16em;text-transform:uppercase;color:var(--ink);
  background:linear-gradient(180deg,var(--chalk),var(--paper2));
  border:1px solid var(--brass);padding:12px 24px;border-radius:2px;cursor:pointer;
  box-shadow:0 1px 0 rgba(255,255,255,.5) inset,0 2px 0 var(--brass),0 4px 10px rgba(25,20,10,.26);
  transition:transform .08s ease,box-shadow .08s ease,background .15s ease,border-color .15s ease
}
.u-btn:hover{background:linear-gradient(180deg,#faf6eb,#e6dcc0);border-color:var(--ink)}
.u-btn:focus-visible{outline:2px solid var(--saffron);outline-offset:2px}
.u-btn:active{transform:translateY(2px);box-shadow:0 0 0 var(--brass)}
.u-btn.sm{padding:8px 14px;font-size:13px;letter-spacing:.14em}
.u-btn[disabled]{opacity:.45;cursor:default;pointer-events:none}
.u-btn.pri{border-color:var(--ink);box-shadow:0 1px 0 rgba(255,255,255,.5) inset,0 2px 0 var(--ink),0 4px 10px rgba(25,20,10,.32)}
.u-btn.warn{border-color:var(--rust);color:var(--rust);background:linear-gradient(180deg,#f7efe1,#e4cfa8)}
.u-btn .sf{display:inline-block;width:8px;height:8px;border-radius:50%;background:var(--saffron);border:1px solid var(--ink);margin-right:9px;vertical-align:1px}

/* rules & ornaments */
.u-rule{
  position:relative;height:9px;margin:11px 0;opacity:.62;
  background:linear-gradient(var(--ink),var(--ink)) 0 2px/100% 1px no-repeat,linear-gradient(var(--ink),var(--ink)) 0 6px/100% 1px no-repeat;
}
.u-rule:after{
  content:"";position:absolute;left:50%;top:50%;width:7px;height:7px;
  background:var(--paper);border:1px solid var(--ink);
  transform:translate(-50%,-50%) rotate(45deg);
}
.u-fleur{text-align:center;letter-spacing:.8em;color:var(--brass);font-size:13px}

/* paper */
.u-paper{
  position:relative;
  background:var(--grain),var(--laid),radial-gradient(ellipse at 22% 12%,var(--chalk),#e7ddc2 58%,#d4c7a0);
  box-shadow:0 0 0 1px rgba(138,116,71,.78),0 20px 56px rgba(0,0,0,.58),inset 0 0 64px rgba(150,120,60,.2),inset 0 0 10px rgba(90,70,30,.32);
  border-radius:2px;color:var(--ink)
}
.u-paper.fold:before{
  content:"";position:absolute;inset:0;pointer-events:none;
  background:linear-gradient(90deg,transparent 33%,rgba(60,40,10,.065) 33.3%,transparent 34%,transparent 66%,rgba(60,40,10,.055) 66.3%,transparent 67%)
}

/* doc */
.u-sheet{width:min(680px,92vw);max-height:90vh;display:flex;flex-direction:column;padding:0}
.u-sheet .body{overflow:auto;padding:36px 50px 26px;scrollbar-width:thin;scrollbar-color:var(--brass) transparent;flex:1}
.u-sheet .foot{display:flex;justify-content:space-between;align-items:center;gap:10px;padding:12px 26px 16px;border-top:1px solid rgba(138,116,71,.42);background:rgba(217,207,176,.28)}
.d-title{font:700 28px/1.15 var(--serif);letter-spacing:.08em;text-transform:uppercase;text-align:center;margin:0}
.d-sub{font:italic 500 17px/1.35 var(--serif);text-align:center;color:var(--ink2);margin:5px 0 0}
.d-place{font:700 11.5px/1 var(--serif);letter-spacing:.32em;text-transform:uppercase;text-align:center;color:var(--rust);margin:9px 0 3px}
.d-blocks{margin-top:12px}
.b{margin:0 0 14px;position:relative}
.b.hand{font:italic 500 20px/1.55 var(--hand);color:#232638;transform:rotate(var(--tilt,0deg));text-wrap:pretty}
.b.type{font:400 14.5px/1.68 var(--mono);color:#1e1d1a}
.b.stage{font:italic 500 17px/1.55 var(--serif);color:var(--ink2);text-align:center;padding:0 10%}
.b.speech{font:500 18px/1.55 var(--serif);padding-left:1.3em;text-indent:-1.3em}
.b.speech .who{font:700 12.5px/1 var(--serif);letter-spacing:.2em;text-transform:uppercase;color:var(--ink2);margin-right:.65em;text-indent:0}
.b.small{font:italic 500 14.5px/1.45 var(--serif);color:var(--ink2);text-align:center;margin-top:10px}
.b.cipher{font:700 16px/1.75 var(--mono);letter-spacing:.22em;text-align:center;border-top:1px dotted var(--brass);border-bottom:1px dotted var(--brass);padding:10px 6px;word-break:break-word;color:#23221e;background:rgba(138,116,71,.06)}
.b.margin{font:italic 500 18px/1.4 var(--hand);color:var(--rust);transform:rotate(-1.8deg) translateX(14px);max-width:86%;padding:2px 8px 2px 13px;border-left:2px solid rgba(168,101,31,.55)}
.b.margin.yellow{border-left-color:var(--saffron);background:linear-gradient(transparent 58%,rgba(232,185,35,.32) 58%)}
.b.glyphs{text-align:center;padding:12px 0;border-top:1px solid rgba(138,116,71,.38);border-bottom:1px solid rgba(138,116,71,.38)}
.b.glyphs svg.glyph{display:block}
.b.sign{text-align:center;padding:14px 0}
.b.rule hr,.b.rule .u-rule{margin:8px 0}
.b.rules{display:flex;gap:12px;font:italic 500 18.5px/1.45 var(--hand);color:#232638;align-items:baseline}
.b.rules .n{font:700 14px var(--serif);font-style:normal;letter-spacing:.1em;color:var(--rust);min-width:1.8em;text-align:right}
.b.rules.torn .t{-webkit-mask:linear-gradient(90deg,#000 60%,transparent 98%);mask:linear-gradient(90deg,#000 60%,transparent 98%)}
.b.rules.burned .t{color:#3a2412;text-shadow:0 0 5px rgba(60,30,8,.55);font-weight:700}
.b.rules.hidden .t{display:inline-block;width:70%;height:1.1em;background:radial-gradient(ellipse,rgba(40,25,10,.5),rgba(40,25,10,.08) 70%);filter:blur(1.5px);border-radius:50%}
.b.table svg{width:100%;height:auto;display:block}
.d-wrong .b{animation:u-wob 11s ease-in-out infinite;animation-delay:calc(var(--i,0)*-1.3s)}
.d-wrong .b.speech,.d-wrong .b.stage,.d-wrong .b.type{text-shadow:1.2px 0 0 rgba(168,101,31,.22),-1px .5px 0 rgba(43,42,38,.12)}
.d-wrong .d-title{text-shadow:1.5px 1px 0 rgba(232,185,35,.35)}
.d-wrong .b.speech:nth-child(4n+2){letter-spacing:.012em}
.d-wrong .b.speech:nth-child(5n+3) .x{word-spacing:.18em}
@keyframes u-wob{0%,100%{transform:rotate(var(--tilt,0deg)) translateY(0);letter-spacing:0}45%{transform:rotate(calc(var(--tilt,0deg)*1.9)) translateY(.6px);letter-spacing:.006em}70%{transform:rotate(calc(var(--tilt,0deg)*-.8)) translateY(-.5px)}}
.u-paper.yedge{box-shadow:0 0 0 1px rgba(138,116,71,.75),0 0 0 3px rgba(232,185,35,.82),0 20px 54px rgba(0,0,0,.58),inset 0 0 60px rgba(150,120,60,.22)}
.u-paper.scrap{clip-path:polygon(0 3%,6% 0,15% 2%,29% 0,44% 2%,58% 0,73% 2%,90% 0,100% 3%,99% 30%,100% 55%,98% 80%,100% 97%,85% 100%,66% 98%,48% 100%,30% 98%,12% 100%,2% 98%,0 70%,1% 40%)}

/* gate */
.u-gate{padding:48px 46px 36px;text-align:center}
.u-gate .warn{font:700 13.5px var(--serif);letter-spacing:.5em;color:var(--rust);margin-bottom:14px}
.u-gate p{font:italic 500 19.5px/1.55 var(--serif);margin:0 0 26px}
.u-gate .row{display:flex;gap:14px;justify-content:center}

/* book */
.u-book{
  width:min(1160px,94vw);height:clamp(600px,78vh,820px);max-height:92vh;
  display:grid;grid-template-columns:1fr 1.48fr;position:relative;padding:0;
  box-shadow:0 0 0 1px rgba(138,116,71,.75),0 0 0 6px var(--leather),0 0 0 7px rgba(181,154,90,.45),0 26px 64px rgba(0,0,0,.68),inset 0 0 60px rgba(150,120,60,.2),inset 0 0 8px rgba(90,70,30,.32)
}
.u-book:after{content:"";position:absolute;left:40.3%;top:0;bottom:0;width:40px;transform:translateX(-50%);background:linear-gradient(90deg,transparent,rgba(50,34,10,.16) 44%,rgba(43,30,10,.36) 50%,rgba(50,34,10,.16) 56%,transparent);pointer-events:none}
.u-book .l{padding:28px 24px 20px 36px;overflow:auto;scrollbar-width:thin;scrollbar-color:var(--brass) transparent;border-right:1px solid rgba(138,116,71,.22)}
.u-book.wide{grid-template-columns:1fr}.u-book.wide:after{display:none}.u-book.wide .l{display:none}
.u-book .r{padding:28px 34px 16px 42px;overflow:auto;display:flex;flex-direction:column;scrollbar-width:thin;scrollbar-color:var(--brass) transparent}
.u-book .r .body{padding:4px 8px 16px;overflow:auto;flex:1;scrollbar-width:thin;scrollbar-color:var(--brass) transparent}
.u-book .r .foot{display:flex;justify-content:space-between;align-items:center;gap:8px;border-top:1px solid rgba(138,116,71,.42);padding:11px 4px 0}
.u-tabs{position:absolute;left:calc(100% + 5px);top:36px;display:flex;flex-direction:column;gap:4px;margin-left:0}
.u-tab{
  writing-mode:vertical-rl;font:700 12.5px/1 var(--serif);letter-spacing:.26em;text-transform:uppercase;
  padding:15px 9px;background:linear-gradient(90deg,#c5b88f,#b5a474);color:var(--ink);
  border:1px solid var(--brass);border-left:0;border-radius:0 5px 5px 0;cursor:pointer;
  box-shadow:2px 2px 6px rgba(0,0,0,.35);transition:transform .12s ease,background .15s ease
}
.u-tab:hover{transform:translateX(3px);background:linear-gradient(90deg,#d8ccb0,#c7b88b)}
.u-tab.on{background:linear-gradient(90deg,var(--chalk),var(--paper2));transform:translateX(5px);border-color:var(--ink)}
.u-tab.dis{opacity:.45}
.u-tab .dot{display:inline-block;width:7px;height:7px;border-radius:50%;background:var(--saffron);border:1px solid var(--ink);margin-bottom:6px}
.u-idx h3{font:700 11.5px/1 var(--serif);letter-spacing:.32em;text-transform:uppercase;color:var(--rust);margin:18px 0 7px;padding-bottom:3px;border-bottom:1px solid rgba(138,116,71,.3)}
.u-idx h3:first-child{margin-top:0}
.u-ent{display:flex;gap:9px;align-items:baseline;padding:6px 8px;border-bottom:1px dotted rgba(138,116,71,.55);cursor:pointer;font:600 16.5px/1.25 var(--serif);transition:background .12s ease}
.u-ent:hover{background:rgba(138,116,71,.14)}.u-ent.on{background:rgba(138,116,71,.24)}
.u-ent .m{flex:0 0 auto;width:8px;height:8px;border-radius:50%;border:1px solid var(--ink);margin-top:4px}
.u-ent .m.new{background:var(--saffron)}
.u-ent small{display:block;font:italic 500 13.5px/1.3 var(--serif);color:var(--ink2)}
.u-empty{font:italic 500 17.5px/1.55 var(--serif);color:var(--ink2);padding:24px 6px}
.u-x{position:absolute;right:12px;top:9px;width:30px;height:30px;border:0;background:none;font:24px/1 var(--serif);cursor:pointer;color:var(--ink2);z-index:3;border-radius:2px;transition:color .12s,background .12s}
.u-x:hover{color:var(--ink);background:rgba(138,116,71,.14)}

/* album */
.u-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(178px,1fr));gap:20px 18px;padding:8px 4px}
.u-ph{
  background:var(--chalk);padding:8px 8px 11px;border:1px solid rgba(138,116,71,.35);
  box-shadow:0 3px 8px rgba(30,24,10,.36);transform:rotate(var(--r,0deg));cursor:pointer;
  transition:transform .16s ease,box-shadow .16s ease;position:relative
}
.u-ph:before,.u-ph:after{content:"";position:absolute;width:10px;height:10px;border:1.5px solid rgba(43,42,38,.45);pointer-events:none}
.u-ph:before{left:4px;top:4px;border-right:0;border-bottom:0}.u-ph:after{right:4px;bottom:4px;border-left:0;border-top:0}
.u-ph:hover{transform:rotate(0) scale(1.04);box-shadow:0 8px 18px rgba(30,24,10,.45);z-index:2}
.u-ph img{display:block;width:100%;aspect-ratio:16/10;object-fit:cover;filter:sepia(.32) contrast(1.06);background:#222}
.u-ph .cap{font:italic 500 15px/1.25 var(--hand);color:#232638;margin-top:7px;min-height:2.4em}
.u-ph .ann{position:absolute;right:7px;top:7px;width:15px;height:15px;border:1px solid var(--ink);border-radius:50%;opacity:.75;background:rgba(244,239,226,.78)}
.u-ph .ann:after{content:"";position:absolute;inset:3px;border-radius:50%;border:1px dashed var(--rust)}
.u-big{display:flex;flex-direction:column;gap:14px;align-items:center}
.u-big .fr{background:var(--chalk);padding:12px 12px 16px;border:1px solid rgba(138,116,71,.45);box-shadow:0 10px 32px rgba(0,0,0,.48);position:relative}
.u-big img{display:block;max-width:min(760px,80vw);max-height:54vh;filter:sepia(.32) contrast(1.06)}
.u-big .cap{font:italic 500 20px/1.3 var(--hand);color:#232638;margin-top:9px}
.u-big .note{font:italic 500 17.5px/1.4 var(--hand);color:var(--rust);margin-top:5px}
.u-chip{display:inline-flex;gap:3px;margin-right:6px;vertical-align:middle}

/* radio */
.u-radio{width:min(900px,95vw);padding:22px 28px 20px}
.u-radio h2{font:700 16px var(--serif);letter-spacing:.36em;text-transform:uppercase;text-align:center;margin:0 0 10px}
.u-radio canvas{display:block;width:100%;border:1px solid var(--brass);box-shadow:0 0 0 1px rgba(43,42,38,.18) inset;background:#e6dcc0;border-radius:2px}
.u-dialrow{display:flex;gap:20px;align-items:center;margin:13px 0}
.u-dialrow .dial{flex:1;position:relative;height:74px;cursor:ew-resize;touch-action:none}
.u-dialrow .read{font:700 20px/1 var(--mono);font-variant-numeric:tabular-nums;width:130px;text-align:center;border:1px solid var(--ink);padding:10px 6px;background:rgba(43,42,38,.06);border-radius:2px;transition:background .15s}
.u-radio .log{font:italic 500 16px/1.45 var(--hand);color:#232638;margin-top:10px;max-height:72px;overflow:auto;padding-top:6px;border-top:1px dotted rgba(138,116,71,.45)}
.u-radio .help{font:italic 500 14.5px/1.4 var(--serif);color:var(--ink2);text-align:center;margin-top:6px}
.u-sw{position:relative;width:54px;height:26px;border:1px solid var(--ink);border-radius:13px;background:rgba(43,42,38,.1);cursor:pointer;flex:0 0 auto;box-shadow:0 1px 3px rgba(0,0,0,.15) inset;transition:background .15s}
.u-sw:after{content:"";position:absolute;left:3px;top:3px;width:18px;height:18px;border-radius:50%;background:var(--ink);transition:left .15s,background .15s}
.u-sw.on{background:rgba(232,185,35,.6)}.u-sw.on:after{left:31px}

/* map */
.u-map{width:clamp(800px,74vw,1120px);max-width:96vw;height:clamp(600px,84vh,920px);max-height:94vh;padding:14px 16px;display:flex;flex-direction:column}
.u-map .bar{display:flex;justify-content:space-between;align-items:baseline;padding:2px 26px 9px 10px;font:600 13px var(--serif);letter-spacing:.22em;text-transform:uppercase;color:var(--ink2)}
.u-map .bar b{font-size:17px;color:var(--ink);letter-spacing:.32em}
.u-map .cv{flex:1;position:relative;min-height:0;border:2px solid var(--ink);outline:1px solid var(--ink);outline-offset:3px;cursor:crosshair;overflow:hidden;box-shadow:inset 0 0 28px rgba(70,54,24,.18)}
.u-map canvas{position:absolute;inset:0;width:100%;height:100%;display:block}
.u-map .tip{position:absolute;pointer-events:none;font:italic 500 16.5px/1.2 var(--hand);color:var(--ink);background:rgba(244,239,226,.96);border:1px solid var(--brass);box-shadow:0 2px 8px rgba(25,20,10,.25);padding:3px 9px;display:none;white-space:nowrap;border-radius:2px}
.u-map input.lbl{position:absolute;font:italic 500 16px var(--hand);background:var(--chalk);border:1px solid var(--ink);padding:3px 7px;width:162px;display:none;box-shadow:0 3px 10px rgba(25,20,10,.25)}
.u-map .leg{padding:10px 10px 0;font:italic 500 14.5px var(--serif);color:var(--ink2);display:flex;justify-content:space-between;gap:16px}

/* phrase */
.u-phrase{width:min(700px,94vw);padding:32px 40px 28px;text-align:center}
.u-phrase .hint{font:italic 500 17.5px/1.5 var(--serif);color:var(--ink2);margin:8px 0 14px}
.u-phrase .line{min-height:66px;padding:8px 8px;border-bottom:2px solid var(--ink);margin:8px 0 5px;text-align:left;display:flex;flex-wrap:wrap;align-items:flex-end;background:rgba(138,116,71,.05)}
.u-phrase .latin{font:400 15px var(--mono);letter-spacing:.3em;color:var(--ink2);min-height:1.35em;text-align:left;margin-bottom:10px}
.u-phrase .msg{min-height:1.5em;font:italic 500 18px/1.4 var(--serif);margin:10px 0}
.u-phrase .msg.bad{color:var(--rust)}
.u-phrase.shake{animation:u-shake .35s}
@keyframes u-shake{20%{transform:translateX(-8px)}40%{transform:translateX(7px)}60%{transform:translateX(-4px)}80%{transform:translateX(3px)}}
.u-kb{display:grid;grid-template-columns:repeat(9,1fr);gap:6px;margin:10px 0}
.u-key{
  border:1px solid var(--brass);background:linear-gradient(180deg,var(--chalk),#ddd2b2);border-radius:2px;cursor:pointer;
  padding:5px 0 3px;font:700 11px var(--mono);color:var(--ink2);display:flex;flex-direction:column;align-items:center;gap:1px;
  box-shadow:0 2px 0 var(--brass);transition:transform .07s,background .12s
}
.u-key:hover{background:#faf6eb;border-color:var(--ink)}.u-key:active{transform:translateY(2px);box-shadow:none}
.u-key svg{width:30px;height:30px}
.u-key.wide{grid-column:span 2;justify-content:center;font-size:12px;padding:10px 0}
.u-slot svg{width:234px;height:234px;margin:0 auto;display:block;cursor:pointer}
.u-slot .tg{display:flex;gap:10px;justify-content:center;margin:8px 0}
.u-slot .on{background:rgba(232,185,35,.48);border-color:var(--ink)}

/* riddle */
.u-riddle{flex-direction:column;gap:24px;backdrop-filter:saturate(.22) contrast(1.08) blur(2px) brightness(.8);-webkit-backdrop-filter:saturate(.22) contrast(1.08) blur(2px) brightness(.8);background:radial-gradient(ellipse at 50% 50%,rgba(233,226,207,.06),rgba(14,11,5,.74))}
.u-riddle .lady{width:min(740px,92vw);padding:32px 44px 28px;text-align:center}
.u-riddle .who{font:700 12px var(--serif);letter-spacing:.5em;text-transform:uppercase;color:var(--rust);margin-bottom:12px}
.u-riddle .q{font:italic 500 25px/1.5 var(--serif);min-height:5.4em}
.u-riddle .tm{position:relative;height:3px;background:rgba(43,42,38,.22);margin-top:16px}
.u-riddle .tm b{position:absolute;left:0;top:-1px;height:5px;background:var(--ink);width:100%}
.u-riddle .slow{font:600 12px var(--serif);letter-spacing:.36em;text-transform:uppercase;color:var(--ink2);margin-top:9px}
.u-opts{display:flex;gap:20px;justify-content:center;flex-wrap:wrap;width:min(840px,94vw)}
.u-opt{min-width:200px;padding:18px 20px 14px;text-align:center;cursor:pointer;transition:transform .16s ease,opacity .4s ease,border-color .15s;position:relative;opacity:0;animation:u-opt .6s ease-out forwards}
.u-opt:nth-child(2){animation-delay:.25s}.u-opt:nth-child(3){animation-delay:.5s}.u-opt:nth-child(4){animation-delay:.75s}
@keyframes u-opt{from{opacity:0;transform:translateY(14px)}to{opacity:1;transform:none}}
.u-opt.dim{animation:none;opacity:.35}
.u-opt:hover{transform:translateY(-4px) scale(1.03);border-color:var(--ink)}
.u-opt .gl{display:flex;justify-content:center;flex-wrap:wrap;min-height:46px}
.u-opt .gl svg{width:34px;height:34px}
.u-opt .lb{font:700 17px var(--serif);letter-spacing:.22em;text-transform:uppercase;margin-top:9px}
.u-opt .k{position:absolute;left:9px;top:7px;font:700 11px var(--mono);color:var(--ink2)}
.u-opt.picked{outline:2px solid var(--ink)}
.u-riddle.done-correct .lady{outline:2px solid var(--saffron);box-shadow:0 0 0 4px rgba(232,185,35,.35),0 20px 56px rgba(0,0,0,.6)}
.u-riddle.done-wrong .lady{animation:u-shake .4s}

/* title */
.u-title{
  flex-direction:column;
  background:radial-gradient(ellipse 68% 58% at 50% 46%,rgba(244,239,226,.54),rgba(233,226,207,.16) 55%,rgba(20,16,8,.68) 100%),linear-gradient(180deg,rgba(244,239,226,.16),rgba(20,16,8,.38));
}
.u-title:before{
  content:"";position:absolute;inset:18px;pointer-events:none;
  border:1px solid rgba(43,42,38,.22);
  box-shadow:0 0 0 1px rgba(244,239,226,.22) inset;
}
.u-title .art{width:min(580px,78vw);margin-bottom:4px;overflow:visible;filter:drop-shadow(0 1px 10px rgba(244,239,226,.55))}
.u-title .eyebrow{font:700 11.5px/1 var(--serif);letter-spacing:.42em;text-transform:uppercase;color:var(--rust);margin-bottom:8px;text-shadow:0 0 10px rgba(244,239,226,.9)}
.u-title h1{font:700 clamp(50px,8.2vw,104px)/1 var(--serif);letter-spacing:.34em;margin:0 0 0 .34em;color:var(--ink);text-shadow:0 0 28px rgba(244,239,226,.92),0 1px 0 rgba(244,239,226,.95)}
.u-title .tag{font:italic 500 20px/1.3 var(--serif);letter-spacing:.13em;color:var(--ink2);margin:10px 0 26px;text-shadow:0 0 14px rgba(244,239,226,.95)}
.u-title .menu{display:flex;flex-direction:column;gap:12px;align-items:stretch;min-width:276px}
.u-title .foot{position:absolute;bottom:26px;left:0;right:0;text-align:center;font:600 12.5px var(--serif);letter-spacing:.22em;text-transform:uppercase;color:var(--ink);text-shadow:0 0 12px rgba(244,239,226,.95),0 0 4px rgba(244,239,226,.95)}
.u-title .ymark{position:absolute;right:5vw;bottom:8vh;opacity:.92}
.u-title .ymark2{position:absolute;right:calc(5vw + 54px);bottom:calc(8vh + 5px);opacity:.5;transform:scale(.8)}
.u-title .yl{font:italic 500 17px var(--serif);color:var(--ink);margin-top:20px;letter-spacing:.1em;opacity:.85;text-shadow:0 0 12px rgba(244,239,226,.95)}
.u-title .fig{transition:opacity 3s}

/* pause + settings */
.u-menu{width:min(440px,92vw);padding:34px 38px 28px;display:flex;flex-direction:column;gap:11px}
.u-menu h2{font:700 23px var(--serif);letter-spacing:.38em;text-transform:uppercase;text-align:center;margin:0}
.u-set{width:min(660px,94vw);max-height:90vh;overflow:auto;padding:28px 38px 24px;scrollbar-width:thin;scrollbar-color:var(--brass) transparent}
.u-set h2{font:700 23px var(--serif);letter-spacing:.38em;text-transform:uppercase;text-align:center;margin:0 0 8px}
.u-set h4{font:700 12px var(--serif);letter-spacing:.3em;text-transform:uppercase;color:var(--rust);margin:18px 0 6px;border-bottom:1px solid rgba(138,116,71,.48);padding-bottom:4px}
.u-row{display:flex;align-items:center;gap:14px;padding:7px 0;font:500 17px var(--serif)}
.u-row label{flex:0 0 156px}
.u-row output{flex:0 0 52px;text-align:right;font:400 13px var(--mono);font-variant-numeric:tabular-nums;color:var(--ink2)}
.u-row input[type=range]{flex:1;-webkit-appearance:none;appearance:none;height:18px;background:transparent;cursor:pointer}
.u-row input[type=range]::-webkit-slider-runnable-track{height:2px;background:rgba(43,42,38,.45);border-radius:1px}
.u-row input[type=range]::-webkit-slider-thumb{-webkit-appearance:none;width:14px;height:14px;border-radius:50%;background:var(--chalk);border:2px solid var(--ink);margin-top:-6px;box-shadow:0 1px 3px rgba(0,0,0,.3);transition:background .12s,transform .12s}
.u-row input[type=range]:hover::-webkit-slider-thumb,.u-row input[type=range]:focus-visible::-webkit-slider-thumb{background:var(--saffron);transform:scale(1.1)}
.u-row input[type=range]::-moz-range-track{height:2px;background:rgba(43,42,38,.45);border-radius:1px}
.u-row input[type=range]::-moz-range-thumb{width:14px;height:14px;border-radius:50%;background:var(--chalk);border:2px solid var(--ink);box-shadow:0 1px 3px rgba(0,0,0,.3)}
.u-row select{flex:1;font:500 16px var(--serif);background:var(--chalk);border:1px solid var(--brass);padding:5px 8px;color:var(--ink);border-radius:2px;cursor:pointer}
.u-keys{display:grid;grid-template-columns:auto 1fr auto 1fr;gap:6px 14px;font:500 15px/1.35 var(--serif);align-items:center}
.u-keys span:nth-child(odd){text-align:right}
.u-confirm{font:italic 500 16.5px var(--serif);text-align:center;margin:6px 0 0;color:var(--ink2)}
.u-fade{animation:u-fade 1.2s}
@media (prefers-reduced-motion:reduce){.d-wrong .b{animation:none}.u-opt{animation-duration:.01s}}
@media (max-width:900px){.u-book{grid-template-columns:1fr}.u-book:after{display:none}#u-dial{transform:scale(.82);transform-origin:0 0}}
`;
