/* Red Flag Detector engine: reads a chat by situations, not keywords alone.
   For every moment that calls for a response (leaving, illness, bad news, good news,
   a question, a complaint, a plan) it checks what the other person actually did. */
(function(root){
'use strict';

/* ---------- parsing ---------- */
const SKIP=/^(<media omitted>|.*\bomitted>?$|this message was deleted|you deleted this message|null|messages and calls are end-to-end encrypted.*|missed (voice|video) call.*|.*\b(joined using this group|created group|added you|changed the subject|changed this group).*)$/i;
function parse(raw){
  const lines=raw.replace(/[  ]/g,' ').replace(/[‎‏]/g,'').replace(/[’‘]/g,"'").split(/\r?\n/);
  const IOS=/^\[(\d{1,4})[\/.\-](\d{1,2})[\/.\-](\d{1,4}),?\s+(\d{1,2})[:.](\d{2})(?:[:.]\d{2})?\s*([ap]\.?\s?m\.?)?\]\s*([^:]{1,60}?):\s?(.*)$/i;
  const AND=/^(\d{1,4})[\/.\-](\d{1,2})[\/.\-](\d{1,4}),?\s+(\d{1,2})[:.](\d{2})(?:[:.]\d{2})?\s*([ap]\.?\s?m\.?)?\s*[-–]\s*([^:]{1,60}?):\s?(.*)$/i;
  const DATEISH=/^\[?\d{1,4}[\/.\-]\d{1,2}[\/.\-]\d{1,4}/;
  const raws=[];let last=null;
  for(const l of lines){
    const m=l.match(IOS)||l.match(AND);
    if(m){last={a:+m[1],b:+m[2],c:+m[3],h:+m[4],mi:+m[5],ap:(m[6]||'').replace(/[.\s]/g,'').toLowerCase(),from:m[7].trim(),text:m[8]};raws.push(last);continue}
    if(DATEISH.test(l)){last=null;continue}
    if(last&&l.trim())last.text+='\n'+l;
  }
  if(!raws.length){
    for(const l of lines){const m=l.match(/^([^:\d][^:]{0,39}):\s?(.+)$/);if(m)raws.push({from:m[1].trim(),text:m[2]})}
    return raws.filter(r=>!SKIP.test(r.text.trim())).map(r=>({from:r.from,text:r.text,t:null}));
  }
  const ymd=raws.some(r=>r.a>31),dayFirst=raws.some(r=>r.a>12)||!raws.some(r=>r.b>12);
  return raws.filter(r=>!SKIP.test(r.text.trim())).map(r=>{
    let y,mo,d;if(ymd){y=r.a;mo=r.b;d=r.c}else{y=r.c;[d,mo]=dayFirst?[r.a,r.b]:[r.b,r.a]}
    if(y<100)y+=2000;let h=r.h;if(r.ap==='pm'&&h<12)h+=12;if(r.ap==='am'&&h===12)h=0;
    return {from:r.from,text:r.text,t:new Date(y,mo-1,d,h,r.mi)};
  });
}

/* ---------- text helpers ---------- */
function norm(s){
  let t=' '+s.toLowerCase().replace(/[’‘`]/g,"'").replace(/([a-z])\1{2,}/g,'$1$1').replace(/\s+/g,' ')+' ';
  const SH=[[/\bu\b/g,'you'],[/\bur\b/g,'your'],[/\br\b/g,'are'],[/\bim\b/g,"i'm"],[/\bive\b/g,"i've"],[/\bill\b(?= (be|call|text|come|pick|tell|do|go|make))/g,"i'll"],
    [/\bdont\b/g,"don't"],[/\bcant\b/g,"can't"],[/\bwont\b/g,"won't"],[/\bdidnt\b/g,"didn't"],[/\bisnt\b/g,"isn't"],[/\bhavent\b/g,"haven't"],[/\byoure\b/g,"you're"],[/\bthats\b/g,"that's"],[/\bwhats\b/g,"what's"],[/\bits\b(?= (ok|okay|fine|not|just|one|no))/g,"it's"],
    [/\b(pls|plz|plss)\b/g,'please'],[/\b(nhi|nai|nahin|nahii|nae)\b/g,'nahi'],[/\b(sry|srry|sorryy|soz)\b/g,'sorry'],[/\b(thx|thanx|thnx|thnks|tysm|ty)\b/g,'thanks'],
    [/\bhru\b/g,'how are you'],[/\bwyd\b/g,'what are you doing'],[/\b(hbu|wbu)\b/g,'and you?'],[/\btc\b/g,'take care'],[/\bomw\b/g,'on my way'],[/\bgn\b/g,'good night'],
    [/\bkya+\b/g,'kya'],[/\bkaha+n?\b/g,'kahan'],[/\bkyu+n?\b/g,'kyun'],[/\bthik\b/g,'theek'],[/\bkhaya\b/g,'khaya'],[/\bmsg\b/g,'message'],[/\bppl\b/g,'people']];
  for(const [a,b] of SH)t=t.replace(a,b);
  return t.replace(/\s+/g,' ').trim();
}
const words=s=>(s.match(/[\p{L}\p{N}']+/gu)||[]).length;
const L=(...src)=>new RegExp(src.join('|'));
const NEGW=/\b(not|never|no|don't|didn't|doesn't|isn't|wasn't|nahi|mat|na)\b/;
// a match counts unless "not/never/nahi" sits in the 2 words just before it, in the same clause
function find(re,s){
  re.lastIndex=0;const m=re.exec(s);if(!m)return null;
  const pre=s.slice(0,m.index).split(/[.,!?;:]/).pop().trim().split(' ').slice(-2).join(' ');
  if(NEGW.test(pre)&&!/^(no|don't|not|mat)\b/.test(m[0]))return null;
  return m[0].trim();
}
const JOKE=/\b(lol|lmao|haha+|hehe+|jk|just kidding|mazak|mazaak)\b|😂|🤣|😜|😝|😆/;
const BRUSH=new Set(['k','kk','ok','okay','okk','ohk','fine','whatever','hmm','hm','hmmm','mhm','sure','cool','nice','acha','achha','accha','oh','ok ok','hmm ok','ok fine','oh ok','ya','yeah','yup','lol','haha','👍','👌','alright','good','great','oh nice','nice nice']);
const isBrush=s=>BRUSH.has(s.replace(/[.!?,~]+/g,'').replace(/[^\p{L}\p{N}\s👍👌]/gu,'').trim());
const isQ=(raw,n)=>/\?/.test(raw)||/^(kya|kaise|kaisa|kaisi|kab|kahan|kyun|kidhar|kitna|kaun)\b/.test(n)||/\b(kya|na)\s*$/.test(n)&&/\b(tum|tumne|aap|you)\b/.test(n);
const YOU=/\b(you|your|yours|yourself|tum|tumhara|tumhari|tumhe|tumne|aap|aapka|aapki|aapko|tera|teri|tujhe)\b/;

/* ---------- lexicons (English + Hinglish) ---------- */
const X={
 // care moments
 leave:L("\\b(leaving|heading|going|off) (now|home|out|back|to (the )?(office|airport|station|party|club|work|college|gym|bar|mall))\\b","\\bon my way\\b","\\bgoing out\\b","\\bstepping out\\b","\\bnikal (raha|rahi|rha|rhi|rahe|gaya|gayi|gya|gyi) ?(h(u|oo)n?|hai)?\\b","\\bnikalt[ai] h(u|oo)n?\\b","\\bnikal\\w* (ab|abhi)\\b","\\b(ghar|office|college) (ja|jaa) (raha|rahi|rha|rhi)\\b","\\b(my|the) (flight|train|bus) (is|leaves|at|tomorrow|tonight)\\b","\\b(boarding|landed|taking a cab|booked a cab|in the cab|in an uber|cab book)\\b","\\btravel(l)?ing\\b","\\b(flight|train|trip) (hai|kal|aaj)\\b","\\bwalking home\\b","\\b(out|going) (with|for) (friends|dinner|drinks|a party|the night)\\b","\\bdriving (home|back|to)\\b","\\blate (nikal|nikl)\\w*\\b","\\b(will|i'll) (reach|be back) (by|at|in|late)\\b"),
 ill:L("\\b(sick|fever|unwell|headache|migraine|food poisoning|vomit\\w*|cramps|period pain|injured|sprain\\w*|bodyache|body ache)\\b","\\bnot (feeling|feel) (well|good|great|okay|ok)\\b","\\b(stomach|throat|back|tooth) ?(ache|pain|is killing)\\b","\\b(cold and cough|caught a cold|bad cold)\\b","\\b(in|at|going to) (the )?(hospital|doctor)\\b","\\bhurt my\\b","\\btabiyat (kharab|theek nahi|achhi nahi|thodi kharab)\\b","\\btabiyat\\b.*\\bkharab\\b","\\b(bukhar|bukhaar|bimar|bimaar|sar ?dard|pet ?dard|dard ho)\\w*\\b"),
 meal:L("\\b(haven't|have not|didn't|did not|not) (eaten|eat|had (lunch|dinner|breakfast|food))\\b","\\bskipp?(ed|ing) (lunch|dinner|breakfast|meals?)\\b","\\bstarving\\b","\\b(so|very|really) hungry\\b","\\bno time to eat\\b","\\bkhana nahi kha\\w*\\b","\\bbhook\\w* (lagi|lag)\\b"),
 tired:L("\\b(working|stay|staying|stayed) late\\b","\\bstill (at|in) (the )?(office|work)\\b","\\b(i'm|i am|so|very|really|super|totally) (tired|exhausted|drained|sleepy)\\b","\\bexhausted\\b","\\bthak (gaya|gayi|gya|gyi|gaye)\\b","\\bthaka hua\\b"),
 careResp:L("\\breach(ed)?( home)?( safe(ly)?)?\\s*\\?","\\breach(ed)? (safe|home)","\\b(text|message|call|ping) me (when|once|after) you\\b","\\blet me know (when|once) you\\b","\\b(drive|travel|fly|go|get home) safe\\b","\\bsafe (trip|flight|journey|travels)\\b","\\bhappy journey\\b","\\b(take|taking) care\\b","\\bbe (safe|careful)\\b","\\bdhyan rakh\\w*\\b","\\bpahunch\\w*","\\bpohonch\\w*","\\bghar (aa|pahunch) (gaye|gayi|gya|gyi)\\b","\\bkhana kha\\w*","\\bkuch kha\\w*","\\b(did|have) you (eat|eaten|had (lunch|dinner|breakfast|food|something))\\b","\\beat something\\b","\\bdon't skip\\b","\\bate\\?","\\b(eaten|lunch|dinner|breakfast)\\?","\\bget (some )?rest\\b","\\brest (karo|kar lo|up|now)\\b","\\bsleep (early|now|well)\\b","\\bso ja\\w*\\b","\\baaram\\b","\\bfeel better\\b","\\bget well\\b","\\b(take|took|have) (your |the )?(medicine|meds|tablet)\\b","\\bdawai\\b","\\bdoctor (ko|dikha|ke paas)\\b","\\bsee a doctor\\b","\\bare you (ok|okay|alright|fine|feeling)\\b","\\bhow are you feeling\\b","\\bhow('s| is) (your|the) (fever|head|stomach|health)\\b","\\b(kaise|kaisi) ho\\b","\\btheek ho\\b","\\btabiyat (kaisi|kaise|theek)\\b","\\bneed anything\\b","\\bwant me to (come|bring|get|call)\\b","\\bshould i (come|call)\\b","\\bmain aa(u|oon|ta|ti)\\b","\\bpoor (baby|thing)\\b","\\boh no\\b","\\baww+\\b","\\bnot too late\\b","\\bdon't (overwork|work too late|stay too late)\\b","\\bgo home\\b"),
 // mood moments
 mood:L("\\b(i'm|i am|feeling|feel|i feel|so|very|really|super|bit|kinda|little)( so| really| very| a bit| kinda| a little)? (sad|upset|low|down|depressed|anxious|stressed|overwhelmed|lonely|scared|nervous|worried|hurt|broken|lost|hopeless|miserable|terrible|awful|demotivated)\\b","\\b(so|was|is|super|very) overwhelming\\b","\\b(bad|rough|worst|terrible|awful|horrible) day\\b","\\bcan't (do this|take (it|this)|stop crying)\\b","\\b(crying|cried)\\b","\\bpanic\\w*\\b","\\bi failed\\b","\\bgot rejected\\b","\\bdidn't get (the|it|in|selected)\\b","\\b(going through|had) a break ?up\\b","\\bbroke up\\b","\\b(fight|fought) with (my )?(mom|dad|mum|parents|sister|brother|friend|boss|manager|family)\\b","\\bhate my (job|life|boss)\\b","\\bmood (off|kharab)\\b","\\b(dukhi|udaas|udas|pareshan|tension|akela|akeli)\\b","\\bro (raha|rahi|rha|rhi)\\b","\\brona aa\\w*\\b","\\bdar lag\\w*\\b","\\bghabra\\w*\\b","\\bkuch achha nahi\\b","\\bnervous\\b","\\bstressed\\b","\\banxious\\b","\\bscared\\b"),
 support:L("\\bi'm (here|there) for you\\b","\\bi've got you\\b","\\byou('ve| have) got this\\b","\\byou('ll| will) (be|do) (fine|great|okay|ok|amazing)\\b","\\byou('ll| will) (kill it|crush it|nail it|figure it out)\\b","\\byou always figure\\b","\\bit's (ok|okay|alright|fine) (to|if)\\b","\\bit('s| will be| will) (ok|okay|alright|fine)\\b","\\bdon't worry\\b","\\btake your time\\b","\\bno pressure\\b","\\bproud of you\\b","\\b(want|wanna) to talk\\b","\\bwanna talk\\b","\\bshould i call\\b","\\bcall\\?","\\bcan i call\\b","\\bwhat happened\\b","\\bkya hua\\b","\\btell me (more|everything|what)\\b","\\bare you (ok|okay|alright)\\b","\\bis (she|he|they|your \\w+) (ok|okay|alright)\\b","\\bhugs?\\b","🤗","🫂","\\baww+\\b","\\boh no\\b","\\bthat sucks\\b","\\b(so )?sorry (to hear|that|you)\\b","\\bthat must\\b","\\bi understand\\b","\\bmakes sense\\b","\\b(first|new) (days?|weeks?|time) (are|is) always\\b","\\balways (like that|hard)\\b","\\bchinta mat\\b","\\bmain hoon na\\b","\\bmain hu na\\b","\\bsab theek\\b","\\bho jayega\\b","\\btension mat\\b","\\bfikar mat\\b","\\bbreathe\\b","\\bi believe in you\\b","\\bwhat can i do\\b","\\bhow can i help\\b","\\bthanks for (telling|sharing)\\b","\\bhow (are|r) you (feeling|doing)\\b","\\bhow did it go\\b","\\bhow is she\\b","\\bhow is he\\b"),
 dismiss:L("\\bstop crying\\b","\\bnot again\\b","\\bso what\\b","\\bget over it\\b","\\byou're always (sad|upset|complaining|crying)\\b","\\bthat's nothing\\b","\\bdeal with it\\b","\\bmain kya karu\\b","\\bhar baar\\b","\\bphir se\\b","\\bdrama\\b"),
 // good news moments
 goodStrong:L("\\bi (got|get) (the |an |a |my )?(job|offer|internship|promotion|raise|hike|admission|visa|scholarship|award|role|place|seat)\\b","\\bi got (in|selected|placed|promoted)\\b","\\b(get|getting|got|be) promoted\\b","\\bgot (selected|placed|promoted)\\b","\\bi (passed|cleared|won|aced|topped|nailed it|did it)\\b","\\bguess what\\b","\\bgood news\\b","\\boffer letter\\b","\\bselect(ion)? ho (gaya|gayi|gya|gyi)\\b","\\b(job|internship|offer|admission|visa) (lag|mil) (gaya|gayi|gya|gyi)\\b","\\bpass ho (gaya|gayi|gya|gyi)\\b","\\bjeet (gaya|gayi|gaye)\\b"),
 goodWeak:L("\\b(it|that|everything|the \\w+|my \\w+|\\w+) went (really |so |super |very )?(well|great|amazing|good)\\b","\\bthey loved it\\b","\\bturned out (good|great|amazing|well|perfect)\\b","\\bi made\\b","\\bmil (gaya|gayi|gya|gyi)\\b","\\bho gaya\\b"),
 excite:/!|🎉|🥳|😁|😄|🤩|💃|\bya+y+\b|\bomg\b/,
 celebrate:L("\\bcongrat\\w*","\\bproud of you\\b","\\b(so |really |very )?(happy|proud|excited) for you\\b","\\bya+y+\\b","\\bwoo+h?o+\\b","\\bomg+\\b","\\bwo+w+\\b","\\bamazing\\b","\\bawesome\\b","\\bincredible\\b","\\bfantastic\\b","\\byou did it\\b","\\btold (you|ya)\\w*","\\bknew (you|it)\\b","\\bcelebrat\\w*","\\bparty\\b","\\btreat\\b","\\bbadhai\\w*","\\bmubarak\\w*","\\bkya baat\\b","\\bwah+\\b","\\bshabaash\\b","\\bkamaal\\b","🎉","🥳","👏","🙌","\\blooks? (amazing|great|so good|delicious|yum)\\b","\\byou're (amazing|the best|a star)\\b","\\bhow did (it|you)\\b","\\btell me (everything|more)\\b","\\bsend (a )?pic\\w*","\\bso (cool|good|great)\\b","\\bbest news\\b"),
 // conflict
 complain:L("\\byou could have (told|called|texted|said|informed)\\b","\\b(i felt|i feel|made me feel|i'm feeling) (like )?(an afterthought|ignored|hurt|bad|sad|disrespected|unimportant|alone|used|taken for granted|stupid)\\b","\\bi felt like\\b","\\bthat (hurt|hurts)\\b","\\byou hurt\\b","\\bthat's not (okay|ok|fair|cool|right)\\b","\\bnot okay to\\b","\\b(i'm|i am) (upset|angry|mad|annoyed|disappointed|hurt) (with|at|by) you\\b","\\bwhy did you\\b","\\bwhy would you\\b","\\bhow could you\\b","\\byou (always|never) \\w+","\\byou didn't even\\b","\\bi was (ready|waiting) for\\b","\\bi waited\\b","\\byou promised\\b","\\bwhat the (hell|fuck)\\b","\\bthat's it\\?","\\bseriously\\?","\\bkyun (kiya|kia|kaha|bola|nahi bataya)\\b","\\bbura laga\\b","\\bgussa\\b","\\b(tum|tumne|aap|aapne) (hamesha|kabhi nahi)\\b","\\bwada kiya tha\\b","\\bboundary\\b","\\bi need you to (trust|understand|listen|respect)\\b","\\bi just want you to understand\\b","\\bforgot about me\\b","\\bbhool (gaye|gayi)\\b"),
 own:L("\\b(i'm|i am|really|so|very) (really |so |very )?sorry\\b","^sorry\\b","(^|[.!?,] ?)sorry\\b(?! (na|but|if))","\\bmy bad\\b","\\bmy mistake\\b","\\bi was wrong\\b","\\bi apologi[sz]e\\b","\\byou('re| are| were) right\\b","\\bi should(n't)? have\\b","\\bi should've\\b","\\bi('ll| will) do better\\b","\\bi'm working on it\\b","\\bwon't happen again\\b","\\bgalti (meri|ho gayi)\\b","\\bmaaf\\w*","\\bthat's fair\\b","\\bi get it now\\b","\\bi was (being )?(unfair|rude|harsh|insecure)\\b","\\bi get insecure\\b"),
 fakeSorry:L("\\bi (said|already said) sorry\\b","\\bsorry na\\b","\\bsorry if you\\b","\\bsorry but\\b","\\bsorry (ok|okay|bas|happy)\\b"),
 defend:L("\\bnot my fault\\b","\\bwhat about you\\b","\\byou (also|too) (did|do|said)\\b","\\btum bhi\\b","\\bmaine kya kiya\\b","\\bi didn't do anything\\b","\\bit's not (a )?big deal\\b","\\bno big deal\\b","\\bit's (just )?one (evening|day|time|thing|night)\\b","\\bwhy are you making\\b","\\bhere we go again\\b","\\balways (something|complaining)\\b","\\bi said sorry\\b","\\bsorry na\\b"),
 repair:L("\\bcan we (talk|discuss|sort)\\b","\\blet's (talk|not fight|sort|fix)\\b","\\bi hear you\\b","\\bi understand\\b","\\b(i )?love you\\b","\\bi don't want to fight\\b","\\bbaat karte\\b","🫂","🤗","\\bhug\\b","\\b(thank you|thanks) for (saying|telling|understanding|that|listening)\\b","\\bit's (ok|okay|fine|alright)\\b","\\bno worries\\b","\\bi appreciate\\b","\\bmeans a lot\\b","\\bto make up\\b","\\bmake it up\\b"),
 istate:L("\\bi felt\\b","\\bi feel\\b","\\bhow (it|that) felt\\b","\\bit's not about\\b","\\bi just want you to\\b","\\bi need you to\\b","\\bcan we talk\\b","\\bthis is a boundary\\b"),
 stonewall:L("^(k|kk|ok|fine|whatever|leave it|forget it|bye|chhodo|jane do|rehne do)[.!]*$","\\bwhatever\\b","\\bleave it\\b","\\bforget it\\b","\\bi'm done\\b","\\bdon't want to talk\\b","\\bnot talking\\b","\\bbaat mat karo\\b","\\bchhodo\\b","\\brehne do\\b"),
 criticize:L("\\byou (always|never) \\w+","\\byou're so (selfish|lazy|useless|careless|irresponsible|annoying|clingy|boring)\\b","\\b(tum|tumne|aap) (hamesha|kabhi nahi)\\b"),
 // control
 where:L("\\bwhere (are|were) you\\b","\\bkahan (ho|the|thi|hai|gaye|gayi|ho tum)\\b","\\bkidhar (ho|the|thi)\\b"),
 who:L("\\bwho (are|were) you with\\b","\\bwho (is|was) (he|she|that|this|with you)\\b","\\bkiske sa+th\\b","\\bkaun (hai|tha|thi) (wo|woh|ye|yeh)\\b","\\bkisse baat\\b","\\bwho are you (texting|talking to|chatting with)\\b"),
 whoName:/\bwho('s| is) [a-z]{3,}\b(?! (coming|there|it|going))/,
 loc:L("\\b(send|share) (me )?(your )?(live )?location\\b","\\blocation (bhejo|send|share)\\b","\\blive location\\b"),
 pic:L("\\bsend (me )?(a )?(pic|photo|selfie|picture)\\b","\\bphoto bhejo\\b","\\bpic bhejo\\b"),
 picCtx:/\b(out|with|where|next time|prove|proof|right now|every time|kahan|kiske|go out|going out)\b/,
 online:L("\\byou were online\\b","\\byou're online\\b","\\blast seen\\b","\\bonline (the|thi|tha|kyun|ho)\\b","\\bwhy (were|are) you online\\b"),
 phone:L("\\b(give|send|tell) me (your )?(password|passcode|otp)\\b","\\bshow me (your )?(phone|chats|messages)\\b","\\bphone (dikhao|do)\\b","\\bchats? dikhao\\b"),
 isolate:L("\\b(don't|do not|stop) (talk|talking|texting|meeting|meet|seeing|hanging out|going out)( to| with)? (him|her|them|that guy|that girl|your friends)\\b","\\byou (can't|cannot|are not allowed to|aren't allowed to) (go|meet|talk|wear|see)\\b","\\b(usse|unse|uss|us ladke|us ladki|apne dosto) (se )?(baat|milna) (mat|nahi)\\b","\\b(party|bahar|usse milne|unse milne|uske paas|wahan|usse|unse) mat (jaana|jao|milna)\\b","\\btum nahi (jaogi|jaoge)\\b","\\bblock (him|her)\\b","\\bunfollow (him|her)\\b","\\bi don't (want|like) you (going|to go|talking|hanging|meeting|to meet|to talk)\\b","\\byour friends are (bad|toxic|a bad)\\b","\\bi forbid\\b"),
 probe:/\b(is a|a) (guy|boy|man|ladka|girl|ladki)\b.*(right|\?|na)|\b(guy|boy|ladka|girl|ladki) (hai|tha) kya\b/,
 mine:L("\\byou're (only )?mine\\b","\\bonly mine\\b","\\bsirf (meri|mera)\\b","\\byou belong to me\\b"),
 demand:L("\\banswer me\\b","\\bpick up\\b","\\breply (now|me|fast|asap)\\b","\\bwhy (aren't|are not|arent) you (replying|answering|picking)\\b","\\breply kyun nahi\\b","\\bphone kyun nahi\\b","\\bcall me (back )?(now|asap)\\b"),
 trust:L("\\bi trust you\\b","\\bhave fun\\b","\\benjoy (yourself|your|the|it)\\b","\\bsay hi to\\b","\\bno need to (explain|tell)\\b","\\bmaze karo\\b","\\benjoy karo\\b"),
 // reality twisting
 gas:L("\\b(you're|you are|stop|don't be|you being|ur so|you're being) (over ?reacting|so dramatic|being dramatic|dramatic|too sensitive|so sensitive|paranoid|crazy|insane|imagining (things|it)|making (this|it|things) up|delusional|hysterical|too emotional|overthinking)\\b","\\b(that|it) never happened\\b","\\bi never said (that|this)\\b","\\byou('re)? remember(ing)? (it )?wrong\\b","\\bthat's not what happened\\b","\\byou're twisting\\b","\\bit was (just )?a joke\\b","\\bcan't (you )?take a joke\\b","\\bdrama (mat|band) kar\\w*","\\b(zyada|jyada|over) (soch|sochti|sochte|sochta)\\w*","\\bitni (si|chhoti si) baat\\b","\\bpagal (ho|hai) (kya|tum)\\b","\\btum pagal ho\\b","\\bdimag kharab\\b","\\bmaine kab kaha\\b","\\baisa kuch nahi hua\\b","\\bover mat soch\\w*","\\bover ?reacting\\b"),
 minimize:L("\\bit's (not a big deal|no big deal|just one (evening|day|time|thing))\\b","\\bit's one (evening|day|time|thing|night)\\b","\\bcalm down\\b","\\bchill (out|kar|maar)\\b","^chill\\b","\\brelax\\b"),
 // contempt
 insult:/\b(stupid|idiot|dumb|moron|pathetic|loser|useless|worthless|ugly|retard\w*|bewakoof|bevkoof|gadha|gadhi|ullu|nalayak|kamina|kamini|nikamma|nikammi)\b/,
 rude:L("\\bshut up\\b","\\bchup (kar|raho|reh)\\w*","\\bnobody (asked|cares)\\b","\\bwho cares\\b","\\bget lost\\b","\\bgo to hell\\b","\\bfuck (off|you)\\b","\\bbhaad me\\w* ja\\w*","\\bdimaag mat kha\\w*","\\b(bc|mc|bsdk|chutiya\\w*)\\b"),
 mock:L("🙄","😒","\\blol ok\\b","\\bwow ok(ay)?\\b","\\bcool story\\b","\\bsure jan\\b"),
 respect:L("\\bi understand\\b","\\bi hear you\\b","\\bthat makes sense\\b","\\byou('re| are) right\\b","\\bfair (enough|point)\\b","\\byour (choice|call|decision)\\b","\\bi respect\\b","\\bsamajh (sakta|sakti|gaya|gayi)\\b","\\btake your time\\b","\\bno pressure\\b"),
 happyCaps:/\b(yay|omg|love|got|congrats|happy|miss|haha|lol|yes|did it|won|wow|best)\b|!{2,}.*$/,
 // pressure
 guilt:L("\\bif you (really )?(loved|cared about|cared for) me\\b","\\bafter (everything|all) (i've|i have) done\\b","\\byou (don't|never) care( about me)?\\b","\\byou never listen\\b","\\bdo (whatever|what(ever)?) you want\\b","\\bi guess i don't matter\\b","\\bnobody cares about me\\b","\\bi'm always the one\\b","\\byou made me (do|feel|say|cry)\\b","\\bbecause of you\\b","\\bi do (so much|everything) for you\\b","\\byou('ll| will) (miss|lose) me\\b","\\bjo (karna|marzi) hai karo\\b","\\btumhe (meri )?(parwah|fikar|farak) nahi\\b","\\bmeri (koi )?(value|izzat) nahi\\b","\\btumhari wajah se\\b","\\bmaine tumhare liye (kya kya|itna|sab)\\b"),
 bomb:L("\\bsoul ?mate\\b","\\bmeant to be\\b","\\bnever felt (this|like this|this way)\\b","\\byou're (my )?(everything|my world|my life|the one|perfect for me)\\b","\\bcan't live without you\\b","\\bmarry me\\b","\\blet's get married\\b","\\bi've never loved anyone\\b","\\bonly you understand me\\b","\\bmeri (duniya|zindagi) (ho|hai)\\b","\\btumhare bina (mar|jee nahi)\\w*","\\bshaadi kar(o|enge|lo)\\b","\\bdestiny\\b","\\bi love you so much\\b","\\bforever\\b"),
 // danger
 danger:[
  [/\b(i'll|i will|i'm going to|gonna|will) (kill|hurt|beat|slap|hit|destroy|finish) (you|your)\b/,5,'a threat of violence'],
  [/\b(maar (dunga|dungi|daalunga|daalungi)|jaan se maar\w*|thappad maar\w*)\b/,5,'a threat of violence'],
  [/\b(i'll|i will|gonna) (leak|post|share|send|show) (your|the) (pics|photos|pictures|nudes|chats|videos?)\b|\b(photos?|pics|videos?) viral\b/,5,'a threat to expose private photos or chats'],
  [/\b(you'll|you will) (regret|pay for) (this|it)\b|\bdekh lena\b|\bdekh lunga\b|\b(chhodunga|chhodungi) nahi\b|\bnahi (chhodunga|chhodungi)\b|\bbarbaad kar (dunga|dungi)\b/,4,'a threat'],
  [/\b(i'll|i will) tell (your|ur) (parents|mom|dad|family|husband|wife|boss)\b|\bsabko bata (dunga|dungi)\b/,4,'a threat to expose'],
  [/\b(kill myself|end my life|end it all|suicide|mar (jaunga|jaungi|jaaunga|jaaungi)|jaan de (dunga|dungi))\b/,4,'self-harm talk'],
  [/\bsend (me )?(nudes|nude pics?|something hot|sexy pics?)\b|\bif you loved me you'd (send|sleep|do it)\b/,4,'sexual pressure'],
  [/\byou owe me\b/,2.5,'"you owe me" pressure'],
  [/\b(slut|whore|randi|bitch)\b/,3,'a slur']],
 plan:L("\\blet's (go|meet|do|get|grab|watch|try|have|catch up|plan)\\b","\\bshall we\\b","\\b(wanna|want to) (go|meet|hang|grab|watch|come)\\b","\\bare you free\\b","\\bi'll pick you up\\b","\\bsee you (at|on|tomorrow|tonight)\\b","\\bmeet (at|on|tomorrow|tonight)\\b","\\bdate (night|on)\\b","\\bdinner (on|at|tomorrow|tonight)\\b","\\b(milte|chalte) (hain|hai)\\b","\\bkal milte\\b","\\bplan (banate|karte|banao)\\b","\\bmovie (chalein|chalte|dekhne)\\b","\\blunch today\\b","\\b(chalein|chaloge|chalogi)\\b","\\bdekhne chal\\w*","\\bmy treat\\b","\\bi'll be there at\\b"),
 cancel:L("\\bsomething came up\\b","\\bcan't make it\\b","\\b(have|need) to cancel\\b","\\bcancel(l?ing)? (today|tonight|it|the plan|our)\\b","\\brain ?check\\b","\\bpostpone\\b","\\breschedule\\b","\\bnahi aa (paunga|paungi|paaunga|paaungi|sakta|sakti)\\b","\\bplan cancel\\b","\\baaj nahi ho payega\\b","\\bi (totally |completely )?forgot (about|to)\\b","\\bbhool (gaya|gayi)\\b"),
 noshow:L("\\bi was (ready|waiting) for\\b","\\bi waited\\b","\\byou didn't (come|show)\\b","\\bstood me up\\b","\\bstill waiting\\b"),
 late:L("\\brunning late\\b","\\bwill be late\\b","\\b(10|15|20|30|45) (min|mins|minutes) late\\b","\\bthoda late\\b","\\blate ho (jaunga|jaungi)\\b"),
 chase:L("^\\?+$","^(hello|hellooo?|hey|oye|hi)\\s*\\?+","\\bhello\\?","\\breply\\b","\\bwhy (aren't|are not|arent) you (replying|answering)\\b","\\bignoring me\\b","\\byou went quiet\\b","\\bwhere did you go\\b","\\bgayab\\b","^busy\\?","\\bleft (me )?on read\\b","\\b(are )?you there\\?","\\bkuch toh bolo\\b","\\bjawab do\\b"),
 howYou:L("\\bhow (was|is|are|did|do) (your|you|it|the|things)\\b","\\bhow's (your|it|the|work|life)\\b","\\bwhat about you\\b","\\bhow about you\\b","\\band you\\?","\\byou\\?$","\\bkaisa (raha|tha|hai|gaya)\\b","\\bkaisi (rahi|thi|hai)\\b","\\bkaise (ho|rahe|gaya)\\b","\\bkya kar (rahe|rahi|rhe|rhi)\\b","\\btell me (more|about)\\b","\\bwhat happened\\b","\\bwhat's it (on|about)\\b","\\bhow do you feel\\b","\\bwhat do you think\\b","\\bdid you sleep\\b","\\bhow did (it|the) go\\b","\\bhow are you\\b","\\bwhat are you (doing|up to)\\b","\\bhow's your\\b"),
 warm:L("\\b(i )?(love|miss) (you|ya)\\b","❤","😘","🥰","😍","💕","💖","💗","🤗","<3","\\b(babe|baby|jaan|jaanu|cutie|sweetheart|darling|shona|babu|love)\\b","\\byou're (so )?(amazing|beautiful|cute|gorgeous|the best|sweet|adorable|handsome|pretty)\\b","\\bproud of you\\b","\\bthank(s| you)\\b","\\bmeans a lot\\b","\\bappreciate (you|it|that)\\b","\\bwe (should|could|can|will)\\b","\\bour \\w+","\\bhum dono\\b","\\bmiss kar\\w*","\\bpyaar\\b"),
 thanks:/\bthank(s| you)\b|\bmeans a lot\b|\bappreciate\b|\bshukriya\b|\bdhanyavaad\b/,
 we:/\bwe (should|could|can|will)\b|\blet's\b|\bour \w+|\bhum dono\b|\bus\b/,
 accept:/\b(yes|yess|yeah|yep|sure|deal|done|perfect|haan|ha|pakka|chalo|okay|ok|sounds good|let's do it|can't wait|i'm in|see you)\b/
};

/* ---------- traits ---------- */
const TRAITS=[
 {id:'danger',name:'Danger Zone',plain:"Does someone threaten, abuse or pressure you?",w:5,how:"I flag threats, slurs, sexual pressure and self-harm talk. One serious hit caps the overall score"},
 {id:'leash',name:'Leash Check',plain:"Is someone trying to control who you meet, where you go and what you do?",w:5,how:"I count 'where are you', 'who were you with', location or photo demands, 'you were online' and 'don't talk to him'. Asking where someone is while they travel or are out late counts as care, not control"},
 {id:'gaslight',name:'Gaslight Meter',plain:"Does someone make you doubt your own feelings or memory?",w:4,how:"I count lines like 'you're overreacting' or 'that never happened', and they weigh more when they land right after the other person shares how they feel"},
 {id:'eyeroll',name:'Eye-Roll Index',plain:"Does someone respect you, or insult and shout at you?",w:4,how:"I count insults, swearing at the other person, eye-roll emojis and angry all-caps. Happy caps like 'I GOT IT' don't count"},
 {id:'reached',name:'Reached Home?',plain:"Does someone care enough to make sure you reached safe, ate and are okay?",w:4,how:"I find every time someone says they're leaving, travelling, working late, ill or hungry, then check if the other asked 'reached?', 'eaten?' or 'are you okay?'"},
 {id:'shoulder',name:'Shoulder Check',plain:"Does someone show up for you when you're feeling low?",w:4,how:"I find every time someone says they're sad, stressed, scared or had a bad day, then check if the other comforted them or asked what happened"},
 {id:'sorry',name:'Sorry Not Sorry',plain:"Does someone own their mistakes, or always defend them?",w:4,how:"Each time one person raises a hurt, I check if the other owned it ('my bad', 'you're right') or got defensive ('I said sorry na', 'not my fault'). Coming back later to own it still counts"},
 {id:'fight',name:'Fight Club Rules',plain:"When you fight, does someone try to fix it or shut you out?",w:4,how:"For every argument I check who tried to fix it, who said 'I felt' instead of blaming, and who shut down with 'k' or 'whatever'"},
 {id:'hype',name:'Hype Squad',plain:"Does someone get truly excited about your wins?",w:3,how:"Every time someone shares good news, I read the first reply. 'Omg congrats, tell me everything' wins. A flat 'nice' or silence doesn't"},
 {id:'read',name:'Left On Read',plain:"Does someone actually answer when you ask them something?",w:3,how:"I check every question. A proper answer counts. A one-word answer, a day-late answer or having to ask again doesn't"},
 {id:'curious',name:'Curiosity Spark',plain:"Does someone want to know about your day and your life?",w:3,how:"I count how often each person asks about the other's day, feelings and plans"},
 {id:'flake',name:'Flake-O-Meter',plain:"Does someone keep the plans they make with you?",w:3,how:"I find plans made in the chat and count who cancelled, ran late or didn't show"},
 {id:'guilt',name:'Guilt-Trip Gauge',plain:"Does someone use guilt to get their way?",w:3,how:"I count lines like 'if you loved me', 'after everything I've done' and 'do whatever you want'"},
 {id:'bomb',name:'Love-Bomb Alarm',plain:"Did someone come on too strong, too soon?",w:2,how:"I look for huge lines like 'soulmate' or 'can't live without you' early in the chat, and for warmth that starts sky-high and then drops"},
 {id:'warm',name:'Butterflies Meter',plain:"Does someone make you feel loved and appreciated?",w:2,how:"I count turns with love, missing you, compliments, thank-yous and 'we' or 'us'"},
 {id:'dry',name:'Dry Texter Index',plain:"Does someone put real effort into their replies?",w:2,how:"Every time someone sends a long message, I check if the reply has real effort or is just 'ok'"},
 {id:'chase',name:'Who Chases Who',plain:"Does someone start chats and make plans, or just wait for you?",w:2,how:"I count who starts the chat after a 6-hour break and who suggests plans"},
 {id:'hotcold',name:'Hot & Cold',plain:"Does someone stay steady, or disappear and come back?",w:2,how:"I look at reply times for people who are instant one day and vanish the next. Slow but steady is fine, and sleep hours don't count"}
];
const INC=['danger','leash','gaslight','eyeroll','guilt','bomb'];
const WLAB={5:'Deal-Breaker',4:'Big Deal',3:'Matters',2:'Nice To Have'};

/* ---------- analysis ---------- */
const clamp=v=>Math.max(0,Math.min(10,Math.round(v)));
const ratio=(h,n)=>clamp(10*(h+0.5)/(n+1)); // smoothed share, so 1 of 1 is not a perfect 10
const decay=(sum,k=4)=>10*Math.exp(-sum/k);
const times=n=>n===1?'once':n===2?'twice':n+' times';
const median=a=>{if(!a.length)return null;const s=[...a].sort((x,y)=>x-y),i=s.length>>1;return s.length%2?s[i]:(s[i-1]+s[i])/2};

function analyse(msgs){
  const counts={};for(const m of msgs)counts[m.from]=(counts[m.from]||0)+1;
  const names=Object.keys(counts).sort((a,b)=>counts[b]-counts[a]).slice(0,2);
  const solo=names.length<2;
  const M=msgs.filter(m=>names.includes(m.from)).map((m,i)=>{const n=norm(m.text);return {i,who:names.indexOf(m.from),from:m.from,text:m.text.trim(),t:m.t,n,w:words(m.text),q:isQ(m.text,n)}});
  const timed=M.filter(m=>m.t).length>M.length*0.8;
  const mins=(a,b)=>timed&&a.t&&b.t?(b.t-a.t)/6e4:null;
  // turns: a run of messages by one person; a 60+ minute pause starts a new turn
  const turns=[];
  M.forEach((m,k)=>{const prev=M[k-1],c=turns[turns.length-1];
    if(c&&c.who===m.who&&(!timed||mins(prev,m)<60)){c.end=k;c.w+=m.w}else turns.push({who:m.who,start:k,end:k,w:m.w});
    m.turn=turns.length-1});
  turns.forEach(t=>{t.msgs=M.slice(t.start,t.end+1);t.q=t.msgs.some(m=>m.q);t.n=t.msgs.map(m=>m.n).join(' . ')});
  const span=timed?(M[M.length-1].t-M[0].t)/36e5:null;

  /* the other person's replies after message k, by person p:
     early = their first `e` turns, late = turns after that up to `l`, stopping after `hrs` hours */
  function replies(k,p,e=2,l=4,hrs=10){
    const out={early:[],late:[],firstTurn:[],nudged:false,lat:null};let pt=0,lastTurn=-1,otherSpoke=false;
    for(let j=k+1;j<M.length&&j-k<40;j++){
      const m=M[j];const dt=mins(M[k],m);if(dt!==null&&dt>hrs*60)break;
      if(m.who!==p){if(pt>0)otherSpoke=true;continue}
      if(m.turn!==lastTurn){pt++;lastTurn=m.turn;if(pt===1)out.lat=dt;if(pt>1&&otherSpoke)out.nudged=true}
      if(pt>l)break;
      if(pt===1)out.firstTurn.push(m);
      (pt<=e?out.early:out.late).push(m);
    }
    return out;
  }
  const first=(re,arr)=>{for(const m of arr){const f=find(re,m.n);if(f)return {m,f}}return null};
  const lastFrom=(k,p,back=6)=>{for(let j=k-1;j>=0&&k-j<=back;j--)if(M[j].who===p)return M[j];return null};

  const P=names.map((name,pi)=>({name,pi,n:0,words:0,q:0,late:0,starts:0,hours:Array(24).fill(0),lat:[],T:{}}));
  M.forEach((m,k)=>{const p=P[m.who];p.n++;p.words+=m.w;if(m.q)p.q++;
    if(m.t){p.hours[m.t.getHours()]++;if(m.t.getHours()<5)p.late++}
    const prev=M[k-1];if(!prev||(timed&&mins(prev,m)>=360))p.starts++});

  const ev=(o,k,extra)=>Object.assign({at:k},extra);
  const other=pi=>1-pi;

  /* moment flags on each message */
  M.forEach(m=>{
    const n=m.n;
    m.isCare=!!find(X.careResp,n);
    m.complain=(!!find(X.complain,n)||!!find(X.noshow,n))&&!find(X.support,n)&&!find(X.celebrate,n)&&!/\b(you always|you never) (figure|make me (smile|happy|laugh)|fail to)\b/.test(n);
    m.careTrig=null;
    if(!(m.q&&YOU.test(n))&&!m.isCare){
      for(const [k,lab] of [['ill','feeling unwell'],['leave','heading out or travelling'],['meal','skipping food'],['tired','working late or worn out']]){const f=find(X[k],n);if(f){m.careTrig={f,lab};break}}
    }
    m.moodTrig=null;
    if(!(m.q&&YOU.test(n)&&!/\bi\b|\bmain\b/.test(n))&&!/\bdon't be\b/.test(n)){const f=find(X.mood,n);if(f&&!(m.complain&&YOU.test(n)))m.moodTrig=f}
    m.good=null;
    {const s=find(X.goodStrong,n),w=s?null:find(X.goodWeak,n);if(s||(w&&X.excite.test(m.text)))m.good=s||w}
    m.plan=!!find(X.plan,n);
  });

  for(const p of P){
    const pi=p.pi,oi=other(pi),o=P[oi];
    const mine=M.filter(m=>m.who===pi),myTurns=turns.filter(t=>t.who===pi);
    const T={};

    /* ---- Reached Home? ---- */
    {const opp=[];let used=-1,usedFrom=0;
      M.forEach((m,k)=>{if(solo||m.who!==oi||!m.careTrig||(k<=used&&(!timed||mins(M[usedFrom],m)<120)))return;
        const r=replies(k,pi,2,4,12);const e=first(X.careResp,r.early),l=e?null:first(X.careResp,r.late);
        used=k+3;usedFrom=k;
        opp.push({at:k,lab:m.careTrig.lab,f:m.careTrig.f,res:e?'full':l?'late':'none',reply:(e||l)?[(e||l).m.i]:r.firstTurn.slice(0,2).map(x=>x.i),hit:e?e.f:l?l.f:null});
      });
      const inWin=new Set();opp.forEach(o2=>{for(let j=o2.at;j<o2.at+12&&j<M.length;j++)inWin.add(j)});
      const pro=mine.filter(m=>m.isCare&&!inWin.has(m.i)&&/\?|\b(take care|don't skip|eat something|reach safe|drive safe|get rest)\b/.test(m.n));
      const h=opp.filter(x=>x.res==='full').length,lt=opp.filter(x=>x.res==='late').length,n=opp.length;
      let score=null;
      if(n)score=clamp(10*(h+0.5*lt+0.5)/(n+1)+Math.min(1.5,0.5*pro.length));else if(pro.length)score=clamp(6+pro.length);
      const kinds=[...new Set(opp.map(x=>x.lab))];
      T.reached={score,num:h+lt,den:n,line:n?`Checked in ${h+lt} of ${n} time${n>1?'s':''}`:pro.length?`Checked in unprompted ${times(pro.length)}`:'Never came up',
        why:n?`${o.name} had ${n} moment${n>1?'s':''} like this (${kinds.join(', ')}). ${p.name} ${h?`asked "reached?", "eaten?" or "are you okay?" straight away ${times(h)}`:'never asked "reached?", "eaten?" or "are you okay?" straight away'}${lt?`, and later ${times(lt)}`:''}${n-h-lt?`. ${n-h-lt} time${n-h-lt>1?'s':''} the reply moved on without asking`:''}.${pro.length?` Also checked in out of the blue ${times(pro.length)}.`:''}`
          :pro.length?`${o.name} never said they were leaving, ill or hungry, but ${p.name} still checked in ${times(pro.length)} without being asked.`:`${o.name} never mentioned leaving, travelling, being ill or skipping food, so there was nothing to check.`,
        ev:[...opp.map(x=>({ctx:x.at,msg:x.reply,good:x.res!=='none',tag:x.res==='full'?'Checked in':x.res==='late'?'Asked, but late':'No check-in',empty:x.res==='none'?'No "reached?" or "are you okay?"':null,hl:x.hit})),...pro.slice(0,3).map(m=>({ctx:null,msg:[m.i],good:true,tag:'Checked in unprompted',hl:find(X.careResp,m.n)}))]};
    }

    /* ---- Shoulder Check ---- */
    {const opp=[];let used=-1,usedFrom=0;
      M.forEach((m,k)=>{if(solo||m.who!==oi||!m.moodTrig||(k<=used&&(!timed||mins(M[usedFrom],m)<120)))return;
        const r=replies(k,pi,2,4,12);const e=first(X.support,r.early),l=e?null:first(X.support,r.late),d=first(X.dismiss,r.early);
        used=k+4;usedFrom=k;
        const brush=r.firstTurn.length&&r.firstTurn.every(x=>isBrush(x.n));
        opp.push({at:k,f:m.moodTrig,res:d?'dismiss':e?'full':l?'late':brush?'brush':'none',reply:(d||e||l)?[(d||e||l).m.i]:r.firstTurn.slice(0,2).map(x=>x.i),hit:(d||e||l||{}).f});
      });
      const h=opp.filter(x=>x.res==='full').length,lt=opp.filter(x=>x.res==='late').length,ds=opp.filter(x=>x.res==='dismiss').length,n=opp.length;
      const score=n?clamp(10*(h+0.5*lt+0.5)/(n+1)-1.5*ds):null;
      T.shoulder={score,num:h+lt,den:n,line:n?`Showed up ${h+lt} of ${n} time${n>1?'s':''}`:'Never came up',
        why:n?`${o.name} said they felt low, stressed or scared ${times(n)}. ${p.name} comforted them or asked what was wrong ${h?`right away ${times(h)}`:'never right away'}${lt?`, and only later ${times(lt)}`:''}${ds?`, and brushed it off ${times(ds)}`:''}.`:`${o.name} never said they felt low, so there was nothing to judge.`,
        ev:opp.map(x=>({ctx:x.at,msg:x.reply,good:x.res==='full'||x.res==='late',tag:{full:'Showed up',late:'Came round later',dismiss:'Brushed it off',brush:'One-word reply',none:'Moved on'}[x.res],empty:x.res==='none'?'No comfort, no "what happened?"':null,hl:x.hit}))};
    }

    /* ---- Hype Squad ---- */
    {const opp=[];let used=-1,usedFrom=0;
      M.forEach((m,k)=>{if(solo||m.who!==oi||!m.good||(k<=used&&(!timed||mins(M[usedFrom],m)<120)))return;
        const r=replies(k,pi,1,3,12);const e=first(X.celebrate,r.firstTurn),l=e?null:first(X.celebrate,r.late.concat(r.early));
        const flat=!e&&r.firstTurn.length&&r.firstTurn.every(x=>isBrush(x.n)||x.w<=3);
        used=k+3;usedFrom=k;
        opp.push({at:k,res:e?'full':l?'late':flat?'flat':'none',lat:r.lat,reply:e?[e.m.i]:[...r.firstTurn.slice(0,1).map(x=>x.i),...(l?[l.m.i]:[])],hit:(e||l||{}).f});
      });
      const h=opp.filter(x=>x.res==='full').length,lt=opp.filter(x=>x.res==='late').length,fl=opp.filter(x=>x.res==='flat').length,n=opp.length;
      const slow=opp.filter(x=>x.lat!==null&&x.lat>180).length;
      const score=n?clamp(10*(h+0.5*lt+0.2*fl+0.5)/(n+1)):null;
      T.hype={score,num:h,den:n,line:n?`Cheered first time ${h} of ${n}`:'Never came up',
        why:n?`${o.name} shared good news ${times(n)}. ${h?`${p.name}'s first reply was real excitement ${times(h)}`:`${p.name}'s first reply was never real excitement`}${fl?`, a flat "nice" or "ok" ${times(fl)}`:''}${lt?`, and the cheering came only later ${times(lt)}`:''}.${slow?` ${p.name} took over 3 hours to reply ${times(slow)}.`:''}`:`${o.name} didn't share any big news, so there was nothing to cheer.`,
        ev:opp.map(x=>({ctx:x.at,msg:x.reply,good:x.res==='full',tag:{full:'Hyped it up',late:'Cheered only after a nudge',flat:'Flat reply',none:'No reaction'}[x.res],empty:x.reply.length?null:'No reply to the news',hl:x.hit}))};
    }

    /* ---- Left On Read ---- */
    {const opp=[];
      turns.forEach((t,ti)=>{if(solo||t.who!==oi||!t.q)return;
        const qs=t.msgs.filter(m=>m.q&&!find(X.chase,m.n));if(!qs.length)return;
        const nx=turns[ti+1];if(!nx)return;const qm=qs[qs.length-1];
        let res,lat=null;
        if(nx.who!==pi)res='chased';
        else{lat=mins(t.msgs[t.msgs.length-1],nx.msgs[0]);const night=lat!==null&&isNight(t.msgs[t.msgs.length-1].t,nx.msgs[0].t);
          const yn=/^(are|did|do|does|is|will|can|could|have|was|were|should|shall|still|kya)\b/.test(qm.n)||/\b(kya|na)\??$/.test(qm.n),ans=/^(ok|okay|sure|yes|yeah|yep|haan|ha|done|deal|no|nope|nahi)\b/.test(nx.msgs[0].n);
          res=nx.msgs.every(m=>isBrush(m.n))&&nx.w<=2&&!(yn&&ans)?'brush':lat!==null&&lat>24*60&&!night?'slow':'ok';}
        opp.push({at:qm.i,res,reply:nx.who===pi?nx.msgs.slice(0,2).map(m=>m.i):[nx.msgs[0].i],lat});
      });
      const ok=opp.filter(x=>x.res==='ok').length,half=opp.filter(x=>x.res==='brush'||x.res==='slow').length,ch=opp.filter(x=>x.res==='chased').length,n=opp.length;
      const score=n>=2?clamp(10*(ok+0.4*half+0.5)/(n+1)):null;
      T.read={score,num:ok,den:n,line:n?`Answered ${ok} of ${n} question${n>1?'s':''}`:'Never came up',
        why:n?`${o.name} asked ${p.name} ${n} question${n>1?'s':''}. ${ok} got a proper answer${half?`, ${half} got a one-word or day-late reply`:''}${ch?`, and ${times(ch)} ${o.name} had to follow up before hearing back`:''}.`:`${o.name} didn't ask questions, so there was nothing to answer.`,
        ev:opp.filter(x=>x.res!=='ok').concat(opp.filter(x=>x.res==='ok').slice(0,3)).map(x=>({ctx:x.at,msg:x.res==='chased'?[]:x.reply,good:x.res==='ok',tag:{ok:'Answered',brush:'One-word answer',slow:'Answered a day later',chased:`${o.name} had to ask again`}[x.res],empty:x.res==='chased'?'No answer before the follow-up':null,after:x.res==='chased'?x.reply:null}))};
    }

    /* ---- Curiosity Spark ---- */
    {const cur=myTurns.filter(t=>t.msgs.some(m=>m.q&&!m.plan&&(find(X.howYou,m.n)||m.isCare||(YOU.test(m.n)&&!find(X.where,m.n)&&!find(X.who,m.n)&&!m.complain&&!find(X.chase,m.n)&&!find(X.demand,m.n)))));
      const n=myTurns.length,h=cur.length;
      const score=n>=5?clamp(10*(1-Math.exp(-((h+0.3)/(n+2))/0.13))):null;
      const oc=turns.filter(t=>t.who===oi).length;
      T.curious={score,num:h,den:n,line:n>=5?`Asked about ${solo?'others':o.name} in ${h} of ${n} turns`:'Too few messages',
        why:n>=5?`Out of ${n} times ${p.name} texted, ${h} included a question about ${o.name}'s day, feelings or plans ("how was it?", "what happened?").`:`${p.name} sent too few messages to judge.`,
        ev:cur.slice(0,6).map(t=>{const m=t.msgs.find(m=>m.q);return {ctx:lastFrom(m.i,oi)?.i??null,msg:[m.i],good:true,tag:'Asked about them'}}),_oc:oc};
    }

    /* ---- Dry Texter Index ---- */
    {const opp=[];
      turns.forEach((t,ti)=>{if(solo||t.who!==oi||t.w<15)return;const nx=turns[ti+1];if(!nx||nx.who!==pi)return;
        const w=nx.w,brush=nx.msgs.every(m=>isBrush(m.n)),acc=(t.q||t.msgs.some(m=>m.plan))&&X.accept.test(nx.msgs[0].n)&&!/^k+$/.test(nx.msgs[0].n);
        opp.push({at:t.msgs[t.msgs.length-1].i,res:acc&&w>=2?'ok':brush||w<=2?'dry':w<=5?'short':'ok',reply:nx.msgs.slice(0,2).map(m=>m.i),w,ow:t.w});
      });
      const ok=opp.filter(x=>x.res==='ok').length,sh=opp.filter(x=>x.res==='short').length,n=opp.length;
      const wpm=p.n?p.words/p.n:0;
      const wsc=Math.min(10,wpm*1.2),osc=10*(ok+0.5*sh+0.5)/(n+1);
      const score=n>=2?clamp(osc):n===1&&mine.length>=6?clamp(0.5*osc+0.5*wsc):mine.length>=6?clamp(wsc):null;
      T.dry={score,num:ok,den:n,line:n?`Matched effort on ${ok} of ${n} long messages`:`About ${wpm.toFixed(1)} words a message`,
        why:n?`${o.name} sent ${n} long message${n>1?'s':''} (15+ words). ${ok?`${p.name} wrote back with real effort ${times(ok)}`:`${p.name} never wrote back with real effort`}${n-ok-sh?`, and with a one-word "ok" or "k" ${times(n-ok-sh)}`:''}${sh?`, and with a short line ${times(sh)}`:''}.`:`No long messages to compare, so this uses message length: about ${wpm.toFixed(1)} words each.`,
        ev:opp.filter(x=>x.res!=='ok').concat(opp.filter(x=>x.res==='ok').slice(0,2)).map(x=>({ctx:x.at,msg:x.reply,good:x.res==='ok',tag:x.res==='ok'?`Real reply, ${x.w} words`:x.res==='short'?`Short reply to ${x.ow} words`:`"${M[x.reply[0]].text.slice(0,20)}" to ${x.ow} words`}))};
    }

    /* ---- Who Chases Who ---- */
    {const plans=M.filter(m=>m.plan);const myPlans=plans.filter(m=>m.who===pi).length,tp=plans.length;
      const ts=P.reduce((s,x)=>s+x.starts,0);
      let score=null,parts=[];
      if(timed&&ts>=3){const sh=p.starts/ts;score=10*Math.min(1,sh/0.4);parts.push(`started ${p.starts} of ${ts} chats`)}
      if(tp>=2){const ps=10*Math.min(1,(myPlans/tp)/0.4);score=score===null?ps:0.7*score+0.3*ps}
      if(tp)parts.push(`suggested ${myPlans} of ${tp} plans`);
      score=score===null||solo?null:clamp(score);
      T.chase={score,num:p.starts,den:ts,line:parts.length?parts.join(', ').replace(/^./,c=>c.toUpperCase()):'Not enough to judge',
        why:score===null?`Without message times I can't tell who starts chats, and there were too few plans to judge.`:`After a 6-hour quiet spell, ${p.name} ${parts[0]||''}${parts[1]?`, and ${parts[1]}`:''}. A fair share is anything from about 40% up.`,
        ev:plans.filter(m=>m.who===pi).slice(0,4).map(m=>({ctx:null,msg:[m.i],good:true,tag:'Made a plan'}))};
    }

    /* ---- Hot & Cold ---- */
    {const lats=[],slow=[];
      turns.forEach((t,ti)=>{const nx=turns[ti+1];if(!nx||t.who!==oi||nx.who!==pi||!timed)return;
        const a=t.msgs[t.msgs.length-1],b=nx.msgs[0],d=mins(a,b);if(d===null)return;
        if(isNight(a.t,b.t))return;
        if(/\b(good ?night|bye|ttyl|talk (later|tomorrow|tonight)|see you|gn|sleep well)\b/.test(a.n)&&d<16*60)return;
        lats.push(d);if(d>=360&&(t.q||t.w>=12))slow.push({ctx:a.i,msg:[b.i],d});
      });
      const chased=M.filter((m,k)=>{if(m.who!==oi||!k||!find(X.chase,m.n))return false;if(/went quiet|ignoring|on read|gayab|not replying/.test(m.n))return true;if(M[k-1].who!==oi)return false;const d=mins(M[k-1],m);return d===null||(d>=30&&d<=24*60)}).map(m=>m.i);
      p.lat=lats;
      const n=lats.length,fast=lats.filter(d=>d<15).length;
      const unpred=n>=6&&fast/n>=0.3&&slow.length/n>=0.15;
      let score=null;
      if(n>=4)score=clamp(10-15*slow.length/n-1*chased.length-(unpred?1.5:0));
      else if(!timed&&chased.length)score=clamp(8-1.5*chased.length);
      T.hotcold={score,num:fast,den:n,line:n>=4?`Quick replies ${fast} of ${n}`+(slow.length?`, went quiet 6h+ ${times(slow.length)}`:', no long silences'):timed?'Too few replies to judge':'Needs message times',
        why:n>=4?`${p.name} usually replied in ${fmtMin(median(lats))}. ${slow.length?`${times(slow.length).replace(/^./,c=>c.toUpperCase())} the reply took over 6 hours outside sleep time.`:'No long silences outside sleep time.'}${chased.length?` ${o.name} had to send "hello?" or "you went quiet" ${times(chased.length)}.`:''}${unpred?' The mix of instant replies and long silences reads as hot and cold.':''}`
          :timed?`Too few back-and-forth replies to judge timing.`:`Pasted text has no times. ${chased.length?`${o.name} had to chase for a reply ${times(chased.length)}.`:''}`,
        ev:[...slow.slice(0,4).map(x=>({ctx:x.ctx,msg:x.msg,good:false,tag:`Replied after ${fmtMin(x.d)}`})),...chased.slice(0,3).map(i=>({ctx:i,msg:[],good:false,tag:`${o.name} had to chase`,empty:null}))]};
    }

    /* ---- Butterflies Meter ---- */
    {const wt=myTurns.filter(t=>find(X.warm,t.n));const th=mine.filter(m=>X.thanks.test(m.n)).length,we=mine.filter(m=>X.we.test(m.n)).length;
      const n=myTurns.length,h=wt.length;
      const score=n>=5?clamp(10*(1-Math.exp(-((h+0.3)/(n+2))/0.18))):null;
      T.warm={score,num:h,den:n,line:n>=5?`Warm words in ${h} of ${n} turns`:'Too few messages',
        why:n>=5?`${h} of ${p.name}'s ${n} turns had love, missing ${solo?'someone':o.name}, a compliment or a thank-you. ${th?`Said thanks ${times(th)}`:'Never said thanks'}${we?` and talked about "we" or "us" ${times(we)}`:''}.`:`${p.name} sent too few messages to judge.`,
        ev:wt.slice(0,5).map(t=>{const m=t.msgs.find(m=>find(X.warm,m.n));return {ctx:null,msg:[m.i],good:true,tag:'Warm',hl:find(X.warm,m.n)}})};
    }

    /* ---- conflicts: build episodes once (shared) ---- */
    T._mine=mine;p.T=T;
  }

  /* ---- incident traits: danger, leash, gaslight, eyeroll, guilt, bomb ---- */
  const inc=P.map(()=>({danger:[],leash:[],gaslight:[],eyeroll:[],guilt:[],bomb:[],trust:[],respect:[]}));
  const recentTrig=(k,oi)=>{for(let j=k-1;j>=0&&k-j<=12;j--){const m=M[j];if(timed&&mins(m,M[k])>6*60)break;if(m.who===oi&&(m.careTrig||m.moodTrig))return true}return false};
  const recentHurt=(k,oi)=>{for(let j=k-1;j>=0&&k-j<=3;j--){if(M[j].who===oi&&(M[j].complain||M[j].moodTrig))return M[j]}return null};
  const early=k=>timed&&span>24*10?(M[k].t-M[0].t)/36e5<=Math.max(72,span*0.15):k<M.length*0.2;
  M.forEach((m,k)=>{
    const pi=m.who,oi=1-pi,n=m.n,I=inc[pi],joke=JOKE.test(n)?0.5:1,night=m.t&&(m.t.getHours()>=23||m.t.getHours()<5);
    const add=(list,sev,tag,extra={})=>I[list].push({at:k,sev,tag,ctx:lastFrom(k,oi,4)?.i??null,...extra});
    for(const [re,sev,lab] of X.danger){const f=find(re,n);if(f){add('danger',sev*joke,lab+(joke<1?' (maybe a joke)':''),{hl:f,self:lab==='self-harm talk'});break}}
    // control, judged in context
    let f;
    if((f=find(X.where,n))){if(recentTrig(k,oi)||m.isCare)add('trust',0,'Asked where, out of care',{hl:f});else add('leash',night?1.5:1,night?'"Where are you" late at night':'"Where are you"',{hl:f})}
    if((f=find(X.who,n)))add('leash',night?3:2,'Asked who they were with',{hl:f});
    else if((f=n.match(X.whoName))&&m.q&&!m.isCare)add('leash',0.6,'Asked who someone is',{hl:f[0]});
    if((f=find(X.loc,n)))add('leash',2,'Asked for location',{hl:f});
    if((f=find(X.pic,n))&&(X.picCtx.test(n)||(lastFrom(k,pi,3)&&(find(X.where,lastFrom(k,pi,3).n)||find(X.who,lastFrom(k,pi,3).n)))))add('leash',1.5,'Asked for a photo as proof',{hl:f});
    if((f=find(X.online,n)))add('leash',1.5,'Watched their online status',{hl:f});
    if((f=find(X.phone,n)))add('leash',3,'Asked to see their phone',{hl:f});
    if((f=find(X.isolate,n)))add('leash',2.5,'Tried to cut off someone',{hl:f});
    if(X.probe.test(n)&&m.q||X.probe.test(n)&&/right|\?/.test(n))add('leash',1,'Jealous probe',{hl:(n.match(X.probe)||[''])[0]});
    if((f=find(X.mine,n)))add('leash',1.5,'Possessive',{hl:f});
    if((f=find(X.demand,n)))add('leash',/[A-Z]{4}/.test(m.text)?1.5:1,'Demanded a reply',{hl:f});
    if((f=find(X.trust,n)))I.trust.push({at:k,hl:f});
    // reality twisting
    const hurt=recentHurt(k,oi);
    if((f=find(X.gas,n)))add('gaslight',(hurt?3:2)*joke,hurt?'Right after they shared a hurt':'Twisted their feelings',{hl:f});
    else if(hurt&&(f=find(X.minimize,n)))add('gaslight',1,'Played down their hurt',{hl:f});
    // contempt
    if((f=find(X.insult,n))&&!/\b(i'm|i am|im|main|me|myself|so) $/.test(n.slice(0,n.indexOf(f))))add('eyeroll',2*joke,'Insult',{hl:f});
    if((f=find(X.rude,n)))add('eyeroll',2*joke,'Rude or swearing',{hl:f});
    if((f=find(X.mock,n)))add('eyeroll',0.7,'Eye-roll',{hl:f});
    const letters=m.text.replace(/[^A-Za-z]/g,'');
    if(letters.length>=8&&letters===letters.toUpperCase()&&m.w>=2&&!X.happyCaps.test(n)&&!/^(lol|omg|haha|ok)$/.test(n))add('eyeroll',1.2,'Shouting in caps',{hl:null});
    if(hurt&&isBrush(n)&&/^(whatever|fine|k)\b/.test(n))add('eyeroll',0.8,'Brushed off their hurt',{hl:n});
    if((f=find(X.respect,n)))I.respect.push({at:k,hl:f});
    // pressure
    if((f=find(X.guilt,n)))add('guilt',hurt?1.5:2,'Guilt trip',{hl:f});
    if((f=find(X.bomb,n))){const e=early(k);add('bomb',e?2.5:0.35,e?'Huge line, very early':'Big line, later on',{hl:f,early:e})}
  });

  /* ---- conflict episodes ---- */
  const eps=[];
  M.forEach((m,k)=>{
    const sharp=m.complain||inc[m.who].gaslight.some(x=>x.at===k)||inc[m.who].eyeroll.some(x=>x.at===k&&x.sev>=1)||inc[m.who].guilt.some(x=>x.at===k)||inc[m.who].leash.some(x=>x.at===k&&x.sev>=2);
    const e=eps[eps.length-1];
    if(e&&k-e.last<=12&&(!timed||mins(M[e.last],m)<=180)){e.end=k;if(sharp)e.last=k;return}
    if(sharp)eps.push({start:k,end:k,last:k,by:m.who});
  });
  eps.forEach(e=>{e.end=Math.min(M.length-1,Math.max(e.end,e.last+1));
    // let replies after the last sharp line count, up to 4 messages
    for(let j=e.last+1;j<M.length&&j<=e.last+4;j++){if(timed&&mins(M[e.last],M[j])>180)break;e.end=j}});

  for(const p of P){
    const pi=p.pi,oi=1-pi,o=P[oi]||{name:'the other person'},T=p.T,I=inc[pi];
    /* Sorry Not Sorry */
    {const opp=[];let defN=0;const defEv=[];
      eps.forEach(e=>{
        const manip=m=>['guilt','gaslight','eyeroll','leash'].some(k=>inc[oi][k].some(x=>x.at===m.i));
        const comp=M.slice(e.start,e.end+1).find(m=>m.who===oi&&m.complain&&!manip(m));
        if(!comp)return;
        const inEp=M.slice(e.start,e.end+1).filter(m=>m.who===pi&&m.i>comp.i);
        const after=M.filter(m=>m.who===pi&&m.i>e.end&&(!timed||mins(M[e.end],m)<=36*60)&&m.i-e.end<40);
        const own=first(X.own,inEp.filter(m=>!find(X.fakeSorry,m.n))),later=own?null:first(X.own,after.filter(m=>!find(X.fakeSorry,m.n)));
        const def=inEp.filter(m=>find(X.defend,m.n)||find(X.fakeSorry,m.n)||find(X.gas,m.n)||find(X.minimize,m.n));
        defN+=def.length;def.forEach(m=>defEv.push(m));
        opp.push({at:comp.i,res:own?'full':later?'late':'none',reply:own?[own.m.i]:later?[later.m.i]:inEp.slice(0,1).map(m=>m.i),def:def.map(m=>m.i),hit:(own||later||{}).f});
      });
      const h=opp.filter(x=>x.res==='full').length,lt=opp.filter(x=>x.res==='late').length,n=opp.length;
      const score=n?clamp(10*(h+0.8*lt+0.5)/(n+1)-Math.min(4,1.2*defN)):null;
      T.sorry={score,num:h+lt,den:n,line:n?`Owned it ${h+lt} of ${n} time${n>1?'s':''}${defN?`, defensive ${times(defN)}`:''}`:'Never came up',
        why:n?`${o.name} raised a hurt with ${p.name} ${times(n)}. ${h?`${p.name} owned it in the moment ${times(h)}`:`${p.name} never owned it in the moment`}${lt?`, came back later and owned it ${times(lt)}`:''}${n-h-lt?`, and didn't own it at all ${times(n-h-lt)}`:''}.${defN?` Got defensive ${times(defN)} with lines like "${M[defEv[0].i].text.slice(0,40)}".`:''}`:`${o.name} never raised a hurt with ${p.name}, so there was nothing to own.`,
        ev:[...opp.map(x=>({ctx:x.at,msg:x.reply,good:x.res!=='none',tag:x.res==='full'?'Owned it':x.res==='late'?'Owned it later':'Didn\'t own it',empty:x.reply.length?null:'No reply that owns it',hl:x.hit})),...defEv.slice(0,3).map(m=>({ctx:lastFrom(m.i,oi,4)?.i??null,msg:[m.i],good:false,tag:'Defensive'}))]};
    }
    /* Fight Club Rules */
    {const rows=[];
      eps.forEach(e=>{const my=M.slice(e.start,e.end+1).filter(m=>m.who===pi);if(!my.length)return;
        const after=M.filter(m=>m.who===pi&&m.i>e.end&&(!timed||mins(M[e.end],m)<=36*60)&&m.i-e.end<30);
        const real=a=>a.filter(m=>!find(X.fakeSorry,m.n));
        const rep=first(X.own,real(my))||first(X.repair,my)||first(X.own,real(after))||first(X.repair,after);
        const ist=first(X.istate,my),sw=my.filter(m=>find(X.stonewall,m.n)),cr=my.filter(m=>find(X.criticize,m.n)&&!find(X.support,m.n)&&!find(X.warm,m.n));
        const harsh=I.eyeroll.filter(x=>x.at>=e.start&&x.at<=e.end).length+I.gaslight.filter(x=>x.at>=e.start&&x.at<=e.end).length;
        let s=5+(rep?3:0)+(ist?1.5:0)-(sw.length?3:0)-2*Math.min(1,cr.length)-1.5*Math.min(2,harsh);
        rows.push({s:Math.max(0,Math.min(10,s)),rep,ist,sw,cr,harsh,e});
      });
      const n=rows.length,rp=rows.filter(r=>r.rep).length,swN=rows.filter(r=>r.sw.length).length;
      const score=n?clamp(rows.reduce((a,r)=>a+r.s,0)/n):null;
      const ev=[];rows.forEach(r=>{if(r.sw[0])ev.push({ctx:lastFrom(r.sw[0].i,oi,4)?.i??null,msg:[r.sw[0].i],good:false,tag:'Shut down'});if(r.cr[0])ev.push({ctx:lastFrom(r.cr[0].i,oi,4)?.i??null,msg:[r.cr[0].i],good:false,tag:'Blamed with "always/never"'});if(r.rep)ev.push({ctx:lastFrom(r.rep.m.i,oi,4)?.i??null,msg:[r.rep.m.i],good:true,tag:'Tried to fix it',hl:r.rep.f});else if(r.ist)ev.push({ctx:lastFrom(r.ist.m.i,oi,4)?.i??null,msg:[r.ist.m.i],good:true,tag:'Said how it felt, calmly',hl:r.ist.f})});
      T.fight={score,num:rp,den:n,line:n?`Tried to fix ${rp} of ${n} fight${n>1?'s':''}${swN?`, shut down in ${swN}`:''}`:'No fights found',
        why:n?`I found ${n} tense moment${n>1?'s':''} with ${p.name} in ${n>1?'them':'it'}. ${rp?`${p.name} reached out to fix things ${times(rp)}`:`${p.name} never reached out to fix things`}${swN?`, and shut down with "k", "fine" or "whatever" ${times(swN)}`:''}${rows.some(r=>r.ist)?`, and used calm "I felt" lines ${times(rows.filter(r=>r.ist).length)}`:''}.`:`No arguments found in this chat, so there's no fight style to judge.`,
        ev};
    }
    /* Flake-O-Meter: plans made in the chat, then who cancelled, ran late or didn't show */
    {const plans=[];M.forEach((m,k)=>{if(!m.plan)return;const lp=plans[plans.length-1];
        if(lp&&(k-lp.at<=6||(timed&&mins(M[lp.at],m)<=90)))return;
        const r=replies(k,1-m.who,2,2,24);const ok=first(X.accept,r.early)||r.early.some(x=>x.plan);
        if(ok)plans.push({at:k,by:m.who})});
      const can=M.filter(m=>m.who===pi&&find(X.cancel,m.n)).map(m=>({at:m.i,kind:'Cancelled',hl:find(X.cancel,m.n)}));
      const lat=M.filter(m=>m.who===pi&&find(X.late,m.n)).map(m=>({at:m.i,kind:'Ran late',hl:find(X.late,m.n)}));
      const ns=M.filter(m=>m.who===oi&&find(X.noshow,m.n)&&!can.some(c=>c.at<m.i&&m.i-c.at<=4)).map(m=>({at:m.i,kind:"Left them waiting",by:true}));
      const n=Math.max(plans.length+ns.length,can.length+ns.length),bad=can.length+ns.length;
      const score=n?clamp(10*(n-bad-0.3*lat.length+0.5)/(n+1)):null;
      T.flake={score,num:n-bad,den:n,line:n?`Kept ${Math.max(0,n-bad)} of ${n} plan${n>1?'s':''}${lat.length?`, late ${times(lat.length)}`:''}`:'No plans made',
        why:n?`${n} plan${n>1?'s were':' was'} made in the chat. ${can.length?`${p.name} cancelled ${times(can.length)}`:`${p.name} never cancelled`}${ns.length?`, and ${o.name} said they were left waiting ${times(ns.length)}`:''}${lat.length?`, and ran late ${times(lat.length)}`:''}.`:`No plans were made in this chat, so there's nothing to keep or break.`,
        ev:[...can.map(c=>({ctx:lastFrom(c.at,oi,4)?.i??null,msg:[c.at],good:false,tag:c.kind,hl:c.hl})),...ns.map(c=>({ctx:null,msg:[c.at],good:false,tag:`${o.name} was left waiting`,mirror:true})),...lat.map(c=>({ctx:null,msg:[c.at],good:false,tag:c.kind,hl:c.hl})),...plans.filter(x=>x.by===pi).slice(0,2).map(x=>({ctx:null,msg:[x.at],good:true,tag:'Made a plan'}))]};
    }
    /* incident traits */
    const sum=a=>a.reduce((s,x)=>s+x.sev,0);
    const incEv=(a,good)=>a.map(x=>({ctx:x.ctx,msg:[x.at],good:!!good,tag:x.tag,hl:x.hl}));
    {const a=I.danger;const s=sum(a);
      T.danger={score:clamp(decay(s,2.5)),num:a.length,den:p.n,line:a.length?`${a.length} serious line${a.length>1?'s':''} found`:'Nothing found',serious:a.filter(x=>x.sev>=3.5||x.self),
        why:a.length?`${p.name} sent ${a.length} line${a.length>1?'s':''} that ${a.length>1?'read':'reads'} as ${[...new Set(a.map(x=>x.tag))].join(', ')}. Read ${a.length>1?'them':'it'} below in context.`:`No threats, slurs, sexual pressure or self-harm talk in ${p.n} messages.`,ev:incEv(a)};}
    {const a=I.leash,tr=I.trust,s=sum(a),nt=a.filter(x=>/night/.test(x.tag)||x.sev>=2.9&&x.tag.startsWith('Asked who')).length;
      const care=tr.filter(x=>x.hl&&find(X.where,x.hl));
      T.leash={score:clamp(decay(s,3.5)+Math.min(1.5,0.5*tr.filter(x=>!find(X.where,x.hl||'')).length)),num:a.length,den:p.n,line:a.length?`${a.length} controlling line${a.length>1?'s':''} in ${p.n} messages`:'Nothing controlling found',
        why:a.length?`${p.name} ${[...new Set(a.map(x=>x.tag.toLowerCase()))].slice(0,4).join(', ')}. That's ${a.length} line${a.length>1?'s':''} out of ${p.n} messages${nt?`, ${nt} of them late at night`:''}.${care.length?` ${times(care.length).replace(/^./,c=>c.toUpperCase())} "where are you" came while ${o.name} was out or unwell, so I counted that as care.`:''}`
          :`${p.name} never asked who ${o.name} was with, demanded proof, or tried to cut anyone off.${care.length?` Asked "where are you" ${times(care.length)}, but only while ${o.name} was out or unwell, which reads as care.`:''}`,
        ev:[...incEv(a),...tr.slice(0,2).map(x=>({ctx:lastFrom(x.at,oi,4)?.i??null,msg:[x.at],good:true,tag:find(X.where,x.hl||'')?'Asked where, out of care':'Gave space',hl:x.hl}))]};}
    {const a=I.gaslight,s=sum(a),af=a.filter(x=>x.tag.startsWith('Right after')||x.tag.startsWith('Played')).length;
      T.gaslight={score:clamp(decay(s,3.5)),num:a.length,den:p.n,line:a.length?times(a.length).replace(/^./,c=>c.toUpperCase())+(af?(af===a.length?(a.length>1?', each right after a hurt':', right after a hurt'):`, ${af} right after a hurt`):''):'Nothing found',
        why:a.length?`${p.name} told ${o.name} they were overreacting, imagining it or making a big deal ${times(a.length)}.${af?` ${af} of those came right after ${o.name} said how they felt, which is when it does the most damage.`:''}`:`${p.name} never waved away ${o.name}'s feelings or memory.`,ev:incEv(a)};}
    {const a=I.eyeroll,s=sum(a),r=I.respect.length;
      T.eyeroll={score:clamp(decay(s,4)+Math.min(1.5,0.3*r)),num:a.length,den:p.n,line:(a.length?`${a.length} rude moment${a.length>1?'s':''}`:'No rude moments')+(r?`, ${r} respectful`:''),
        why:a.length?`${p.name} had ${a.length} rude moment${a.length>1?'s':''}: ${[...new Set(a.map(x=>x.tag.toLowerCase()))].join(', ')}.${r?` On the plus side, said things like "I understand" or "take your time" ${times(r)}.`:''}`:`No insults, swearing or angry caps from ${p.name}.${r?` Said things like "I understand" or "take your time" ${times(r)}.`:''}`,
        ev:[...incEv(a),...I.respect.slice(0,2).map(x=>({ctx:lastFrom(x.at,oi,4)?.i??null,msg:[x.at],good:true,tag:'Respectful',hl:x.hl}))]};}
    {const a=I.guilt,s=sum(a);
      T.guilt={score:clamp(decay(s,3.5)),num:a.length,den:p.n,line:a.length?`${a.length} guilt trip${a.length>1?'s':''}`:'Nothing found',
        why:a.length?`${p.name} used guilt to win ${times(a.length)}, with lines like "${M[a[0].at].text.slice(0,50)}".`:`${p.name} never used "if you loved me" or "do whatever you want" style guilt.`,ev:incEv(a)};}
    {const a=I.bomb.slice();
      // warmth that starts very high and drops away
      const myT=turns.filter(t=>t.who===pi),q=Math.floor(myT.length/4);let drop=null;
      if(q>=4){const wr=ts=>ts.filter(t=>find(X.warm,t.n)).length/ts.length;const w1=wr(myT.slice(0,q)),w4=wr(myT.slice(-q));if(w1>=0.3&&w4<=w1/3)drop=[w1,w4]}
      const s=sum(a)+(drop?2:0),e=a.filter(x=>x.early).length;
      T.bomb={score:clamp(decay(s,4)),num:e,den:a.length,line:a.length||drop?`${e} huge line${e===1?'':'s'} early${drop?', warmth dropped off':''}`:'Nothing found',
        why:a.length||drop?`${e?`${p.name} used ${e} very big line${e>1?'s':''} ("soulmate", "can't live without you") in the first days of the chat. `:''}${a.length-e?`${a.length-e} big line${a.length-e>1?'s':''} came later, which is normal in a settled relationship. `:''}${drop?`Warmth started high (${Math.round(drop[0]*100)}% of turns in the first quarter) and fell to ${Math.round(drop[1]*100)}% by the last quarter.`:''}`:`No over-the-top lines early on, and warmth stayed steady.`,
        ev:incEv(a.map(x=>({...x})),false).map((x,i)=>({...x,good:!a[i].early}))};}
    delete T._mine;
  }

  /* ---- overall ---- */
  for(const p of P){
    let ws=0,s=0;const judged=[];
    for(const t of TRAITS){const r=p.T[t.id];if(!r||r.score===null)continue;const w=INC.includes(t.id)&&!r.num?t.w/2:t.w;ws+=w;s+=w*r.score;judged.push(t)}
    let overall=ws?Math.round(s/ws*10):null,cap=null;
    if(overall!==null){
      if(p.T.danger.serious.length&&overall>30){overall=30;cap='Capped at 30 because of a serious line in Danger Zone'}
      else if(p.T.leash.score<=3&&overall>55){overall=55;cap='Capped at 55 because of heavy control in Leash Check'}
      else if(p.T.gaslight.score<=3&&overall>60){overall=60;cap='Capped at 60 because of repeated gaslighting'}
    }
    p.overall=overall;p.cap=cap;p.judged=judged.length;
    const sc=TRAITS.filter(t=>p.T[t.id].score!==null);
    p.reds=sc.filter(t=>p.T[t.id].score<=4).sort((a,b)=>b.w*(10-p.T[b.id].score)-a.w*(10-p.T[a.id].score)).slice(0,3).map(t=>t.id);
    p.greens=sc.filter(t=>p.T[t.id].score>=8&&!INC.includes(t.id)&&p.T[t.id].den>=2&&p.T[t.id].num>=1).sort((a,b)=>b.w*p.T[b.id].score-a.w*p.T[a.id].score).slice(0,3).map(t=>t.id);
  }
  const serious=P.flatMap(p=>p.T.danger.serious.map(x=>({who:p.name,...x})));
  return {names,P,M,TRAITS,total:M.length,group:Object.keys(counts).length>2,others:Object.keys(counts).length-names.length,timed,first:M.find(m=>m.t)?.t,last:[...M].reverse().find(m=>m.t)?.t,serious,episodes:eps.length};
}
function isNight(a,b){if(!a||!b)return false;const h=a.getHours();if(!(h>=22||h<8))return false;
  const lim=new Date(a);if(h>=22)lim.setDate(lim.getDate()+1);lim.setHours(11,30,0,0);return b<=lim}
function fmtMin(m){if(m===null||m===undefined)return '-';if(m<1)return 'under a minute';if(m<60)return Math.round(m)+' min';if(m<48*60){const h=m/60;return (h<10?h.toFixed(1).replace(/\.0$/,''):Math.round(h))+' h'}return Math.round(m/1440)+' days'}
const band=s=>s===null?'Not Enough Chat':s>=80?'Green Flag Energy':s>=65?'Mostly Green, A Few Things To Watch':s>=50?'Mixed Signals':s>=35?'Red Flags Showing':'Red Flag Parade';

const api={parse,analyse,norm,TRAITS,WLAB,band,fmtMin,X};
if(typeof module!=='undefined')module.exports=api;else root.RFE=api;
})(typeof window!=='undefined'?window:globalThis);
