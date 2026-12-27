const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const css=fs.readFileSync(require.resolve('../assets/site.css'),'utf8');
test('site navigation breaks out of masthead width but preserves page gutters and content constraints',()=>{
  assert.match(css,/body\s*\{[^}]*--site-gutter:\s*clamp\(1rem, 3vw, 2rem\)[^}]*max-width:\s*77rem[^}]*padding:\s*var\(--site-gutter\)/s);
  assert.match(css,/\.site-nav\s*\{[^}]*width:\s*calc\(100vw - 2 \* var\(--site-gutter\)\)[^}]*margin-inline:\s*calc\(\(100% - 100vw\) \/ 2 \+ var\(--site-gutter\)\)/s);
  assert.match(css,/main\s*\{[^}]*max-width:\s*68rem/);
  assert.match(css,/\.site-nav ul\s*\{[^}]*justify-content:\s*center[^}]*text-align:\s*center/s);
  assert.match(css,/\.site-nav li\s*\{[^}]*justify-content:\s*center[^}]*flex:\s*0 0 auto/s);
  assert.match(css,/@media \(min-width: 82rem\)\s*\{\s*\.site-nav ul\s*\{[^}]*justify-content:\s*space-evenly/s);
  assert.doesNotMatch(css,/\.site-nav li\s*\{[^}]*flex:\s*1/);
  assert.match(css,/\.site-nav a\s*\{[^}]*white-space:\s*normal[^}]*text-align:\s*center/s);
});
test('every existing page that uses the site navigation loads the shared stylesheet',()=>{
  const root=path.join(__dirname,'..');
  function visit(dir){
    for(const entry of fs.readdirSync(dir,{withFileTypes:true})){
      if(entry.name.startsWith('.')||entry.name==='assets'||entry.name==='tests')continue;
      const name=path.join(dir,entry.name);if(entry.isDirectory())visit(name);else if(name.endsWith('.html')){
        const html=fs.readFileSync(name,'utf8');if(html.includes('<nav class="site-nav"'))assert.match(html,/href="(?:\.\.\/)*assets\/site\.css"/,name);
      }
    }
  }
  visit(root);
});
