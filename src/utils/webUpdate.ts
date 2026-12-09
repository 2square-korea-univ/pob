/**
 * 웹 새 버전 (docs/OPERATIONS.md) — 운영 서버는 화면 HTML을 no-cache로 내서, 새로 열면 늘 새 버전이 뜬다.
 * 다만 홈 화면에 추가한 웹 앱(iOS)은 닫지 않고 오래 두었다가 다시 켜면 새로 열지 않고 이어서 보인다.
 * 그래서 오래(10분 넘게) 가려져 있다가 다시 보일 때만 /version.json을 다시 읽고, 연 때와 다르면 새로 연다 —
 * 잠깐 다른 앱에 다녀오는 동안 쓰던 글이 날아가지 않게.
 *
 * 순수 TS다 (RN을 부르지 않는다) — HTML 머리(src/app/+html.tsx)에 그대로 들어가고, 서버 시험이 돌려 본다
 * (server/tests/webUpdate.test.ts). version.json이 없으면(개발 서버) 아무것도 하지 않는다.
 */

export const WEB_UPDATE_HIDDEN_MS = 10 * 60 * 1000;

export function webUpdateScript(minHiddenMs: number = WEB_UPDATE_HIDDEN_MS): string {
  return `(function(){try{
if(!window.fetch||!document.addEventListener)return;
var loaded=null,hiddenAt=0;
function read(cb){fetch('/version.json',{cache:'no-store'}).then(function(r){return r.ok?r.text():null}).then(cb,function(){})}
read(function(v){loaded=v});
document.addEventListener('visibilitychange',function(){
if(document.visibilityState==='hidden'){hiddenAt=Date.now();return}
if(!loaded||!hiddenAt||Date.now()-hiddenAt<${minHiddenMs})return;
hiddenAt=0;
read(function(v){if(v&&v!==loaded)location.reload()});
});
}catch(e){}})();`;
}
