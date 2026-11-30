// Pieces of a compiled renderer, in the two shapes a channel can have, for the
// trace adapter's tests. `minified` is copied from a production build (identifiers
// mangled); `readable` is what a development build looks like.
export const minified = [
  "var De=oe=>{if(z)return;k.handle(String(oe.key),oe.press===true,xe=>{var me=M?.remote(xe)??false;return me;},Z8(oe));};",
  "prepareForCommit:()=>{qo={structural:false,nodes:new Set()};return null;},resetAfterCommit(e){var n=qo;qo=void 0;e.commit(true,n?.structural===false?n.nodes:void 0);},",
  'if(at)ta("commit-preparations-ready");var be=W.solve();if(at)ta("commit-layout-solved");var Ue=gT(_,me,be,de,ze);v.set(me,Ue);var lt=()=>{if(Ue.stableGeometry)h4(Ue.fields,Ue.fieldBase);return Ue.fields;};',
  "afterCommit(me){C.cancelPrefetch();var Ge=v.get(me);}",
].join("\n;\n");

export const readable = `
  const onKeyEvent = (event) => {
    if (disposed)
      return;
    keys.handle(String(event.key), event.press === true, (intent) => intent);
  };
  var host = {
    prepareForCommit: () => {
      mutations = { structural: false, nodes: new Set() };
    },
    resetAfterCommit(root) {
      var changes = mutations;
      mutations = void 0;
      root.commit(true);
    },
  };
  const finish = () => {
    const solved = layout.solve();
    const plan = planFields(solved);
    plans.set(tree, plan);
    const reuse = () => {
      if (plan.stableGeometry) reuseSceneGeometry(plan.fields);
    };
  };
  var options = { afterCommit(tree) {
      focus.cancelPrefetch();
  } };
`;
