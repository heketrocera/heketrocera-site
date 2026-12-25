const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const read = file => fs.readFileSync(path.resolve(__dirname, "..", file), "utf8");

function render({labelOnly, width=320, height=70}) {
  const layers = [];
  const label = {textContent: labelOnly ? "Recurse K.A.F.K.A-TRON Protocol" : "The Hound"};
  const image = labelOnly ? null : {
    complete: true, naturalWidth: 100, naturalHeight: 100,
    getAttribute: () => "100"
  };
  const classes = new Set(labelOnly ? ["adventure-restart-display"] : []);
  const display = {
    clientWidth: width, clientHeight: height,
    classList: {
      contains: name => classes.has(name),
      add: name => classes.add(name),
      remove: name => classes.delete(name)
    },
    querySelector: selector => selector.includes("emblem") ? image : label,
    append: (...canvases) => {for (const canvas of canvases) { canvas.isConnected = true; layers.push(canvas); }}
  };
  const document = {
    querySelectorAll: () => [display],
    createElement: () => {
      const calls=[];
      const ctx = {
        fillStyle: "", setTransform() {}, drawImage() {},
        getImageData: (x,y,w,h) => ({data:new Uint8ClampedArray(w*h*4)}),
        fillRect(x,y,w,h) { calls.push({x,y,w,h,color:this.fillStyle}); }
      };
      return {calls, getContext:()=>ctx, setAttribute(){}, remove(){}};
    }
  };
  vm.runInNewContext(read("assets/adventure-choice-display.js"), {
    document, window:{devicePixelRatio:1,addEventListener(){}},
    requestAnimationFrame: fn => {fn();return 1;},cancelAnimationFrame(){}
  });
  return {layers,classes};
}

test("restart links retain their destination and readable label", () => {
  for(const page of ["reem","stag"]) {
    const html=read("kafkatron/"+page+"/index.html");
    assert.match(html,/adventure-continuation--restart" href="\.\.\/" title="Return to K\.A\.F\.K\.A-TRON"/);
    assert.match(html,/adventure-choice-label">Recurse K\.A\.F\.K\.A-TRON Protocol<\/span>/);
    assert.match(html,/src="\.\.\/\.\.\/assets\/adventure-choice-display\.js"/);
  }
});

test("protocol uses transparent background and the existing animated amber light layers", () => {
  const {layers,classes}=render({labelOnly:true});
  assert.ok(classes.has("is-segmented"));
  assert.equal(layers.length,3);
  assert.equal(layers[0].calls.length,0,"unlit background must remain transparent");
  for(const layer of layers.slice(1)) assert.ok(layer.calls.some(c=>/^rgb\(/.test(c.color)));
  const cells=layers.slice(1).flatMap(layer=>layer.calls.filter(c=>/^rgb\(/.test(c.color)));
  assert.ok(cells.some(c=>c.y<35));
  assert.ok(cells.some(c=>c.y>35));
  assert.ok(cells.every(c=>c.x>=0&&c.x+c.w<=320&&c.y>=0&&c.y+c.h<=70));
  assert.match(read("assets/adventure.css"),/\.adventure-continuation--restart \{[^}]*background: transparent/);
});

test("original choice displays retain their unlit cell grid and lit label", async () => {
  const {layers,classes}=render({labelOnly:false,height:320});
  await Promise.resolve();await Promise.resolve();
  assert.ok(classes.has("is-segmented"));
  assert.equal(layers.length,3);
  assert.ok(layers[0].calls.some(c=>c.color==="#221509"));
  assert.ok(layers[1].calls.some(c=>/^rgb\(/.test(c.color)));
});
