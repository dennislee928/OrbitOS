// Refuse to run unless this frame has an opaque sandbox origin.
if (window.parent !== window && window.origin === 'null') {
  const code = window.name;
  window.name = '';
  const source = new Blob([
    code,
    '\n;ReactDOM.createRoot(document.getElementById("root")).render(React.createElement(App));',
  ], { type: 'text/javascript' });
  const url = URL.createObjectURL(source);
  import(url).catch(() => {
    document.getElementById('root').textContent = 'Unable to run installed app';
  }).finally(() => URL.revokeObjectURL(url));
}
