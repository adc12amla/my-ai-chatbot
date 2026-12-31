const $=s=>document.querySelector(s);
let history=[],webSearch=false,busy=false,registerMode=false;
function showAuth(){ $("#authScreen").classList.remove("hidden");$("#app").classList.add("hidden"); }
function showApp(user){$("#authScreen").classList.add("hidden");$("#app").classList.remove("hidden");$("#userEmail").textContent=user.email;loadHistory();}
function authMode(){registerMode=!registerMode;$("#authTitle").textContent=registerMode?"Create your account":"Welcome back";$("#authSubtitle").textContent=registerMode?"Create an account to save your conversations.":"Sign in to continue to your AI workspace.";$("#authSubmit").textContent=registerMode?"Create account":"Sign in";$("#switchText").textContent=registerMode?"Already have an account?":"New here?";$("#switchMode").textContent=registerMode?"Sign in":"Create an account";$("#password").autocomplete=registerMode?"new-password":"current-password";$("#authError").textContent="";}
$("#switchMode").addEventListener("click",authMode);
$("#authForm").addEventListener("submit",async e=>{e.preventDefault();$("#authError").textContent="";$("#authSubmit").disabled=true;try{const r=await fetch(registerMode?"/api/register":"/api/login",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({email:$("#email").value,password:$("#password").value})});const d=await r.json();if(!r.ok)throw Error(d.error);showApp(d.user);}catch(err){$("#authError").textContent=err.message;}finally{$("#authSubmit").disabled=false;}});
async function api(url,options={}){const r=await fetch(url,options);const d=await r.json();if(!r.ok)throw Error(d.error||"Request failed");return d;}
async function loadHistory(){try{const d=await api("/api/history");history=d.messages.map(m=>({role:m.role,content:m.content}));renderHistory();}catch(e){console.error(e);}}
function renderHistory(){const el=$("#messages");el.innerHTML="";$("#welcome").style.display=history.length?"none":"block";history.forEach(m=>addMessage(m.role,m.content));}
function addMessage(role,text){$("#welcome").style.display="none";const row=document.createElement("div");row.className=`message ${role}`;if(role==="assistant"){const av=document.createElement("div");av.className="mini-avatar";av.textContent="✦";row.appendChild(av);}const b=document.createElement("div");b.className="bubble";b.textContent=text;row.appendChild(b);$("#messages").appendChild(row);$("#chatArea").scrollTop=$("#chatArea").scrollHeight;return b;}
async function sendMessage(text=$("#prompt").value.trim()){if(!text||busy)return;$("#prompt").value="";$("#prompt").style.height="auto";addMessage("user",text);const bubble=addMessage("assistant","Thinking…");busy=true;$("#sendBtn").disabled=true;try{const d=await api("/api/chat",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({message:text,webSearch})});bubble.textContent=d.answer;history.push({role:"user",content:text},{role:"assistant",content:d.answer});}catch(e){bubble.textContent=e.message;}finally{busy=false;$("#sendBtn").disabled=false;$("#prompt").focus();}}
$("#sendBtn").addEventListener("click",()=>sendMessage());
$("#prompt").addEventListener("keydown",e=>{if(e.key==="Enter"&&!e.shiftKey){e.preventDefault();sendMessage();}});
$("#prompt").addEventListener("input",()=>{$("#prompt").style.height="auto";$("#prompt").style.height=Math.min($("#prompt").scrollHeight,180)+"px";});
document.querySelectorAll(".suggestion").forEach(b=>b.addEventListener("click",()=>sendMessage(b.dataset.prompt)));
$("#newChat").addEventListener("click",()=>{$("#messages").innerHTML="";$("#welcome").style.display="block";$("#sidebar").classList.remove("open");});
$("#clearChat").addEventListener("click",async()=>{if(confirm("Delete all saved messages in this conversation?")){await api("/api/history",{method:"DELETE"});history=[];$("#messages").innerHTML="";$("#welcome").style.display="block";}});
$("#logout").addEventListener("click",async()=>{await api("/api/logout",{method:"POST"});history=[];showAuth();});
$("#webToggle").addEventListener("click",()=>{webSearch=!webSearch;$("#webToggle").setAttribute("aria-pressed",String(webSearch));});
$("#menuBtn").addEventListener("click",()=>$("#sidebar").classList.toggle("open"));
const SR=window.SpeechRecognition||window.webkitSpeechRecognition;
$("#voiceBtn").addEventListener("click",()=>{if(!SR){alert("Voice input is not supported in this browser. Try Chrome.");return;}const rec=new SR();rec.lang=navigator.language||"en-US";rec.onresult=e=>{$("#prompt").value=e.results[0][0].transcript;$("#prompt").focus();};rec.start();});
api("/api/me").then(d=>d.user?showApp(d.user):showAuth()).catch(showAuth);
