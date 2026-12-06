(function (App) {
  'use strict';

  function toast(msg, type) {
    var el = document.createElement('div');
    el.className = 'toast ' + (type || '');
    el.textContent = msg;
    document.body.appendChild(el);
    setTimeout(function () { el.classList.add('show'); }, 10);
    setTimeout(function () { el.remove(); }, 2600);
  }

  function banner(msg, type) {
    var host = document.getElementById('app') || document.body;
    var old = document.getElementById('app-banner');
    if (old) old.remove();
    var el = document.createElement('div');
    el.id = 'app-banner';
    el.className = 'app-banner ' + (type || 'warn');
    el.innerHTML = '<div class="app-banner-msg"></div><button class="app-banner-x" aria-label="关闭">×</button>';
    el.querySelector('.app-banner-msg').textContent = msg;
    el.querySelector('.app-banner-x').onclick = function () { el.remove(); };
    host.insertBefore(el, host.firstChild);
    return el;
  }

  function promptBox(title, placeholder, cb) {
    var mask = document.createElement('div');
    mask.className = 'modal-mask';
    mask.innerHTML = '<div class="modal"><div class="modal-msg">' + App.util.escapeHtml(title) + '</div>' +
      '<input class="modal-input" placeholder="' + App.util.escapeHtml(placeholder || '') + '">' +
      '<div class="modal-actions"><button class="btn-ghost" data-no>取消</button><button class="btn-primary" data-yes>确定</button></div></div>';
    document.body.appendChild(mask);
    var input = mask.querySelector('.modal-input');
    input.focus();
    function ok() {
      var v = input.value.trim();
      if (!v) { input.focus(); return; }
      mask.remove();
      cb(v);
    }
    mask.querySelector('[data-no]').onclick = function () { mask.remove(); };
    mask.querySelector('[data-yes]').onclick = ok;
    input.addEventListener('keydown', function (e) { if (e.key === 'Enter') ok(); });
    return mask;
  }

  function confirmBox(msg, onYes) {
    var mask = document.createElement('div');
    mask.className = 'modal-mask';
    mask.innerHTML = '<div class="modal"><div class="modal-msg">' + App.util.escapeHtml(msg) + '</div>' +
      '<div class="modal-actions"><button class="btn-ghost" data-no>取消</button><button class="btn-primary" data-yes>确定</button></div></div>';
    document.body.appendChild(mask);
    mask.querySelector('[data-no]').onclick = function () { mask.remove(); };
    mask.querySelector('[data-yes]').onclick = function () { mask.remove(); onYes(); };
  }

  function sheet(title, contentHtml, onMount, onClose) {
    var mask = document.createElement('div');
    mask.className = 'modal-mask sheet-mask';
    mask.innerHTML = '<div class="sheet"><div class="sheet-head"><span>' + App.util.escapeHtml(title) +
      '</span><button class="sheet-close">×</button></div><div class="sheet-body"></div></div>';
    var body = mask.querySelector('.sheet-body');
    body.innerHTML = contentHtml;
    document.body.appendChild(mask);
    function close() {
      if (onClose) onClose();
      if (mask.parentNode) mask.remove();
    }
    mask.querySelector('.sheet-close').onclick = close;
    mask.addEventListener('click', function (e) { if (e.target === mask) close(); });
    if (onMount) onMount(body, mask);
    return mask;
  }

  function selectField(label, id, options, selected) {
    return '<label class="field"><span>' + label + '</span><select id="' + id + '">' +
      options.map(function (o) {
        var val = typeof o === 'string' ? o : o.id;
        var name = typeof o === 'string' ? o : o.name;
        return '<option value="' + val + '"' + (val === selected ? ' selected' : '') + '>' + App.util.escapeHtml(name) + '</option>';
      }).join('') + '</select></label>';
  }

  App.ui = { toast, banner, confirmBox, promptBox, sheet, selectField };
})(window.App = window.App || {});
