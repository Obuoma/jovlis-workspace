(function(){
if(window.__jv)return;window.__jv=1;
var LAB='https://obuoma.github.io/jovlis-workspace/?courses=va,sales,marketing,crm,automation,coding&plan=advanced';
function ic(d){return '<svg class="jv-ico" viewBox="0 0 24 24"><path d="'+d+'"/></svg>'}
var ITEMS=[
['lab','Practice Lab','M9 3h6M10 3v6L5 19a2 2 0 0 0 2 3h10a2 2 0 0 0 2-3l-5-10V3'],
['assignments','Assignments','M6 3h9l4 4v14H6zM14 3v5h5M9 13h6M9 17h6'],
['messages','Messages','M4 5h16v11H9l-5 4z'],
['career','Career Center','M3 8h18v12H3zM8 8V5h8v3M3 13h18'],
['tools','Tools Library','M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z'],
['calendar','My Calendar','M4 6h16v14H4zM4 10h16M8 3v4M16 3v4'],
['notes','My Notes','M5 3h14v18H5zM9 8h6M9 12h6M9 16h4']
];
var IMG='https://obuoma.github.io/jovlis-workspace/ghl/img/';
var COVER={'Virtual Assistance':'va','Sales & Lead Generation':'sales','Digital Marketing & Social Media':'marketing','CRM & Operations':'crm','Automation & AI':'automation'};
function cover(n){return COVER[n]?'<div class="jv-cover" style="background-image:url('+IMG+COVER[n]+'.jpg)"><span>'+n+'</span></div>':''}
var TOOLS=[
['Virtual Assistance',[
['Google Workspace','Docs, Sheets, Drive, Gmail and Calendar for everyday admin.','https://workspace.google.com'],
['Microsoft 365','Word, Excel, PowerPoint and Outlook.','https://www.microsoft365.com'],
['Slack','Team and client chat.','https://slack.com'],
['Trello','Simple boards to track client work.','https://trello.com'],
['Notion','Notes, tasks and client wikis in one place.','https://www.notion.so'],
['Zoom','Video calls and recordings.','https://zoom.us'],
['Asana','Projects and task tracking for teams.','https://asana.com'],
['ClickUp','Tasks, docs and project management.','https://clickup.com']]],
['Sales & Lead Generation',[
['HubSpot','CRM for pipelines, contacts and deals.','https://www.hubspot.com'],
['Pipedrive','Sales CRM built around deal stages.','https://www.pipedrive.com'],
['Apollo','Find and reach prospects.','https://www.apollo.io'],
['LinkedIn Sales Navigator','Search and track leads on LinkedIn.','https://business.linkedin.com/sales-solutions/sales-navigator'],
['Calendly','Let prospects book time without back and forth.','https://calendly.com']]],
['Digital Marketing & Social Media',[
['Meta Ads Manager','Run Facebook and Instagram ads.','https://www.facebook.com/adsmanager'],
['Google Ads','Search and display advertising.','https://ads.google.com'],
['Google Analytics 4','Website and campaign analytics.','https://analytics.google.com'],
['Search Console','See how your site performs in Google Search.','https://search.google.com/search-console'],
['Mailchimp','Email campaigns and audiences.','https://mailchimp.com'],
['Canva','Quick graphics and social posts.','https://www.canva.com'],
['Buffer','Schedule and review social posts.','https://buffer.com'],
['Looker Studio','Reports and dashboards from your data.','https://lookerstudio.google.com']]],
['CRM & Operations',[
['HubSpot','CRM for contacts, tickets and renewals.','https://www.hubspot.com'],
['Salesforce','Enterprise CRM used by many companies.','https://www.salesforce.com'],
['Zendesk','Support tickets and help centre.','https://www.zendesk.com'],
['Freshdesk','Customer support desk.','https://freshdesk.com'],
['Intercom','Customer messaging and support.','https://www.intercom.com'],
['Zoho CRM','CRM for small and mid-size teams.','https://www.zoho.com/crm']]],
['Automation & AI',[
['Zapier','Connect apps and automate repeat tasks.','https://zapier.com'],
['Make','Visual workflow automation.','https://www.make.com'],
['n8n','Open workflow automation you can build on.','https://n8n.io'],
['Boost.space','Data sync and automation hub.','https://boost.space'],
['Supabase','Database and back end for simple apps.','https://supabase.com'],
['Railway','Host small apps and automations.','https://railway.com'],
['GitHub','Store and share code and workflows.','https://github.com'],
['ChatGPT','AI assistant to speed up everyday work.','https://chatgpt.com'],
['Slack','Alerts and team chat for your workflows.','https://slack.com']]]
];
var PAGES={
lab:function(){return '<h1>Practice Lab</h1><p class="jv-sub">Practise real work in a safe workspace. Your progress is saved as you go. It runs best in its own browser tab.</p><div class="jv-progs">'+Object.keys(COVER).map(function(k){return '<div class="jv-prog" style="background-image:url('+IMG+COVER[k]+'.jpg)"><span>'+k+'</span></div>'}).join('')+'</div><a class="jv-btn" style="margin:0 0 16px" target="_blank" rel="noopener" href="'+LAB+'">Open Practice Lab in a new tab</a><iframe title="Practice Lab" src="'+LAB+'" allow="microphone; autoplay; clipboard-write; fullscreen"></iframe>'},
assignments:function(){return '<h1>Assignments</h1><p class="jv-sub">Assignments sit inside each lesson, so you can do them right after you learn the topic.</p><div class="jv-empty">Open a course, pick a lesson and look for the assignment at the end.<br><a class="jv-btn" href="/courses">Go to My Courses</a></div>'},
messages:function(){return '<h1>Messages</h1><p class="jv-sub">Ask your instructor or the JOVLIS team a question.</p><div class="jv-empty">Use the chat button to start a conversation.<br><button class="jv-btn" id="jv-chat">Open chat</button></div>'},
career:function(){return '<h1>Career Center</h1><p class="jv-sub">Turn what you learn into paid work.</p><div class="jv-grid"><div class="jv-card"><b>Build your portfolio</b><span>Save your best Practice Lab work and course assignments as proof of skill.</span></div><div class="jv-card"><b>Prepare your profile</b><span>Write a clear one-page CV and a short profile for freelance platforms.</span></div><div class="jv-card"><b>Practise client conversations</b><span>Use the Practice Lab to rehearse calls, briefs and hand-offs.</span><a href="#jv-lab">Open Practice Lab</a></div></div>'},
tools:function(){return '<h1>Tools Library</h1><p class="jv-sub">The tools used across JOVLIS courses. Each link goes to the tool\'s main site, where you can usually start on a free plan or trial and practise. Plans and pricing change, so check each site. Your course may use a different tool for some exercises, and the lessons will say so.</p>'+TOOLS.map(function(g){return cover(g[0])+'<h2 class="jv-h2">'+g[0]+'</h2><div class="jv-grid">'+g[1].map(function(t){return '<div class="jv-card"><b>'+t[0]+'</b><span>'+t[1]+'</span><a target="_blank" rel="noopener" href="'+t[2]+'">Open site</a></div>'}).join('')+'</div>'}).join('')},
calendar:function(){return '<h1>My Calendar</h1><p class="jv-sub">Plan your study time and class deadlines. Add any item to Google Calendar, Apple Calendar or Outlook. Your list is saved on this device.</p><div class="jv-form"><input id="jv-ct" placeholder="What are you planning? e.g. Module 3 practice"><input id="jv-cd" type="date"><input id="jv-cs" type="time" value="18:00"><select id="jv-cl"><option value="30">30 min</option><option value="60" selected>1 hour</option><option value="90">1.5 hours</option><option value="120">2 hours</option></select><button class="jv-btn" id="jv-cadd" type="button">Add</button></div><div id="jv-clist"></div>'},
notes:function(){return '<h1>My Notes</h1><p class="jv-sub">Write down what you learn. Notes are saved on this device.</p><textarea id="jv-notes" placeholder="Start typing..."></textarea>'},
certificates:function(){return '<h1>Certificates</h1><p class="jv-sub">Finish a course to earn your JOVLIS certificate.</p><div class="jv-empty">Your certificates will appear here once you complete a course.<br><a class="jv-btn" href="/courses">Continue learning</a></div>'},
profile:function(){return '<h1>Profile & Settings</h1><p class="jv-sub">Update your name, photo and password.</p><div class="jv-empty">Use the round profile button at the top right of the page.</div>'}
};
var panel,lastNav;
function geom(){var m=document.querySelector('.cp-main-content');if(!panel||!m)return;var r=m.getBoundingClientRect();panel.style.left=r.left+'px';panel.style.top=r.top+'px';panel.style.right='0';panel.style.bottom='0'}
function pad(n){return (n<10?'0':'')+n}
function stamp(d){return d.getFullYear()+pad(d.getMonth()+1)+pad(d.getDate())+'T'+pad(d.getHours())+pad(d.getMinutes())+'00'}
function esc(t){return String(t).replace(/[&<>"]/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]})}
function calLoad(){try{return JSON.parse(localStorage.getItem('jv-cal')||'[]')}catch(e){return []}}
function calSave(a){try{localStorage.setItem('jv-cal',JSON.stringify(a))}catch(e){}}
function initCal(){
 var list=document.getElementById('jv-clist');if(!list)return;
 var d=document.getElementById('jv-cd');if(d&&!d.value){var t=new Date();d.value=t.getFullYear()+'-'+pad(t.getMonth()+1)+'-'+pad(t.getDate())}
 function draw(){
  var a=calLoad().sort(function(x,y){return x.start<y.start?-1:1});
  if(!a.length){list.innerHTML='<div class="jv-empty">Nothing planned yet. Add your first study block above.</div>';return}
  list.innerHTML=a.map(function(e,i){
   var s=new Date(e.start),f=new Date(s.getTime()+e.min*60000);
   var g='https://calendar.google.com/calendar/render?action=TEMPLATE&text='+encodeURIComponent(e.title)+'&dates='+stamp(s)+'/'+stamp(f)+'&details='+encodeURIComponent('Planned in JOVLIS Student Hub');
   return '<div class="jv-card jv-row"><div><b>'+esc(e.title)+'</b><span>'+s.toLocaleString([], {weekday:'short',day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'})+' · '+e.min+' min</span></div><div class="jv-acts"><a target="_blank" rel="noopener" href="'+g+'">Add to Google</a><a href="#" data-ics="'+i+'">.ics file</a><a href="#" data-del="'+i+'">Remove</a></div></div>'}).join('');
 }
 document.getElementById('jv-cadd').onclick=function(){
  var t=document.getElementById('jv-ct').value.trim(),dv=document.getElementById('jv-cd').value,tv=document.getElementById('jv-cs').value;
  if(!t||!dv||!tv)return;
  var a=calLoad();a.push({title:t,start:new Date(dv+'T'+tv).toISOString(),min:+document.getElementById('jv-cl').value});calSave(a);document.getElementById('jv-ct').value='';draw();
 };
 list.onclick=function(ev){
  var x=ev.target.closest('a');if(!x)return;
  var del=x.getAttribute('data-del'),ics=x.getAttribute('data-ics');
  if(del!==null){ev.preventDefault();var a=calLoad().sort(function(p,q){return p.start<q.start?-1:1});a.splice(+del,1);calSave(a);draw()}
  if(ics!==null){ev.preventDefault();var a2=calLoad().sort(function(p,q){return p.start<q.start?-1:1}),e=a2[+ics],s=new Date(e.start),f=new Date(s.getTime()+e.min*60000);
   var body=['BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//JOVLIS//Student Hub//EN','BEGIN:VEVENT','UID:'+s.getTime()+'@jovlis.org','DTSTAMP:'+stamp(new Date())+'Z'.replace('Z',''),'DTSTART:'+stamp(s),'DTEND:'+stamp(f),'SUMMARY:'+e.title.replace(/[,;\\]/g,' '),'END:VEVENT','END:VCALENDAR'].join('\r\n');
   var u=URL.createObjectURL(new Blob([body],{type:'text/calendar'})),l=document.createElement('a');l.href=u;l.download='jovlis-study.ics';document.body.appendChild(l);l.click();l.remove()}
 };
 draw();
}
function show(key){
 if(!PAGES[key]){hide();return}
 if(!panel){panel=document.createElement('div');panel.id='jv-panel';document.body.appendChild(panel)}
 panel.innerHTML=PAGES[key]();panel.style.display='block';geom();document.body.classList.add('jv-open');
 document.querySelectorAll('.app-sidebar-nav-item__link').forEach(function(a){a.classList.toggle('jv-active',a.getAttribute('data-jv')===key)});
 var n=document.getElementById('jv-notes');if(n){try{n.value=localStorage.getItem('jv-notes')||''}catch(e){}n.oninput=function(){try{localStorage.setItem('jv-notes',n.value)}catch(e){}}}
 initCal();
 var c=document.getElementById('jv-chat');if(c)c.onclick=function(){var b=document.querySelector('header button[aria-label="Open chat"]');if(b)b.click()};
 var title=document.querySelector('.cp-topbar p.hr-text-lg');
}
function hide(){if(panel)panel.style.display='none';document.body.classList.remove('jv-open');document.querySelectorAll('.jv-active').forEach(function(a){a.classList.remove('jv-active')})}
function route(){var h=location.hash;if(/^#jv-/.test(h))show(h.slice(4));else hide()}
function build(){
 var nav=document.querySelector('nav.app-sidebar-nav');if(!nav||nav.querySelector('[data-jv-group]'))return;
 var sec=document.createElement('section');sec.className='app-sidebar-group w-full relative';sec.setAttribute('data-jv-group','1');
 var tpl=nav.querySelector('li.app-sidebar-nav-item a');
 sec.innerHTML='<h2 class="hr-text hr-text-lg hr-text-medium h-[38px] pl-[0.625rem] flex items-center text-on-sidebar opacity-70 text-nowrap">Learning</h2><ul class="m-0 w-full list-none p-0">'+ITEMS.map(function(i){return '<li class="app-sidebar-nav-item relative m-0 w-full list-none p-0"><a data-jv="'+i[0]+'" href="#jv-'+i[0]+'" class="app-sidebar-nav-item__link flex w-full min-w-0 cursor-pointer items-center justify-start gap-2 rounded-md p-2 text-nowrap h-[38px] text-inherit no-underline">'+ic(i[2])+'<span class="app-sidebar-nav-item__label min-w-0 truncate"><span class="hr-text hr-text-2xl hr-text-medium min-w-0 truncate">'+i[1]+'</span></span></a></li>'}).join('')+'</ul>';
 var groups=nav.querySelectorAll('section.app-sidebar-group');var after=groups[1]||groups[0];
 after.parentNode.insertBefore(sec,after.nextSibling);
}
document.addEventListener('click',function(e){var a=e.target.closest&&e.target.closest('a');if(!a)return;
 if(a.hasAttribute('data-jv')){e.preventDefault();e.stopPropagation();location.hash='jv-'+a.getAttribute('data-jv');route();var dm=document.querySelector('.hr-drawer-mask');if(dm)dm.click();return}
 if(a.closest('nav.app-sidebar-nav')||a.getAttribute('href')==='/courses'||a.getAttribute('href')==='/dashboard'){hide()}
},true);
window.addEventListener('hashchange',route);window.addEventListener('resize',geom);
new MutationObserver(function(){build();geom()}).observe(document.documentElement,{childList:true,subtree:true});
build();route();
})();
