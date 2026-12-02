// SDK ports used while constructing the candidate's root, before onMount.
// The KeyHandler returns its fields so the recording host can observe the
// same focus request the installed channel sends to SceneGraph.
exports.KeyHandler = (fields) => fields;
exports.createElement = (type) => ({ type });
exports.createEffect = () => {};
exports.onMount = () => {};
exports.onCleanup = () => {};
exports.useLifecycle = () => ({});
exports.useLaunchConfig = () => ({ launchParams: () => ({}) });
exports.useInput = () => ({ inputParams: () => null });
exports.transactionManager = { startTransaction() {} };
exports.tmTransaction = { setProperty() {}, insertNode() {} };
