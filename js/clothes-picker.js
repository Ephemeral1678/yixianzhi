/* The #pick route edits a temporary selection. Only 确定 changes the fitting screen. */
function initClothesPicker(readSelection, applySelection) {
  const page = $('#clothesPicker'), stage = $('#tryonStage');
  const mine = $('#mineGrid'), saved = $('#outfitGrid');
  const openButton = $('#btnPickClothes');
  let draft = null, category = '全部', scene = '全部';

  function filters(root, values, select) {
    root.innerHTML = values.map(value =>
      `<button data-c="${value}" aria-pressed="${value === '全部'}">${value}</button>`).join('');
    root.onclick = event => {
      const button = event.target.closest('[data-c]');
      if (!button) return;
      for (const item of root.children) item.setAttribute('aria-pressed', item === button);
      select(button.dataset.c);
    };
  }
  filters($('#catChips'), CATS, value => {
    category = value;
    renderMine();
    mine.scrollTop = 0;
  });
  filters($('#sceneChipsD'), ['全部', ...WardrobeModel.scenes], value => {
    scene = value;
    renderSaved();
    saved.scrollTop = 0;
  });

  function switchTab(tab) {
    for (const b of $$('[data-t]', page)) {
      const active = b.dataset.t === tab;
      b.setAttribute('aria-pressed', active);
      document.getElementById(b.getAttribute('aria-controls')).hidden = !active;
    }
  }
  for (const b of $$('[data-t]', page)) b.onclick = () => switchTab(b.dataset.t);

  const mark = '<span class="pick-mark">' + uiIcon('check') + '</span>';
  const empty = text => '<p class="picker-empty">' + uiIcon('hanger') + text + '</p>';
  function renderMine() {
    const items = selectableItems().filter(it => category === '全部' || it.cat === category);
    const jobs = segCardList().map(c => '<div class="scan">' + segCardInner(c) + '</div>').join('');
    mine.innerHTML = jobs + items.map(it => {
      const source = isPresetItem(it.id) ? '预设' : it.ownership === 'wishlist' ? '想买' : '';
      const badge = source ? '<span class="preset-badge">' + source + '</span>' : '';
      return `<button class="pick-card" data-i="${escapeHTML(it.id)}" aria-pressed="${draft.items.includes(it.id)}">
        <span class="pick-photo">${itemImg(it)}${badge}${mark}</span>
        <span class="pick-name">${escapeHTML(it.name)}</span>
      </button>`;
    }).join('') || empty('还没有这类单品，点右上角添加衣物');
    bindSegRetry();
  }
  function renderSaved() {
    const outfits = Store.get().customOutfits.filter(o => scene === '全部' || o.scene === scene);
    saved.innerHTML = outfits.map(o => {
      const items = o.items.map(itemById).filter(Boolean);
      const missing = o.items.length - items.length;
      const photos = items.slice(0, 4).map(it => itemImg(it)).join('');
      return `<button class="pick-card" data-o="${escapeHTML(o.id)}" aria-pressed="${draft.outfitId === o.id}" ${items.length ? '' : 'disabled'}>
        <span class="pick-photo"><span class="combo">${photos}</span>${mark}</span>
        <span class="pick-name">${escapeHTML(o.name)}${missing ? ' · 缺 ' + missing + ' 件' : ''}</span>
      </button>`;
    }).join('') || empty(scene === '全部' ? '还没有保存搭配' : '这个场景还没有搭配');
  }
  function renderSelection() {
    const items = draft.items.map(itemById).filter(Boolean);
    $('#selectionCount').textContent = '已选 ' + items.length + ' 件';
    $('#clearPicker').hidden = !items.length;
    $('#selectedItems').innerHTML = items.map(it =>
      `<button class="picked-item" data-remove="${escapeHTML(it.id)}" aria-label="移除${escapeHTML(it.name)}">${itemImg(it)}${uiIcon('x')}</button>`
    ).join('');
    for (const b of $$('[data-i]', mine)) b.setAttribute('aria-pressed', draft.items.includes(b.dataset.i));
    for (const b of $$('[data-o]', saved)) b.setAttribute('aria-pressed', draft.outfitId === b.dataset.o);
  }
  function refresh() {
    if (!draft) return;
    draft.items = draft.items.filter(id => itemById(id));
    if (draft.outfitId && !outfitById(draft.outfitId)) draft.outfitId = null;
    renderMine();
    renderSaved();
    renderSelection();
  }

  function toggleItem(id) {
    const item = itemById(id);
    if (!item) return refresh();
    const remove = draft.items.includes(id);
    const next = draft.items.filter(otherId => {
      const other = itemById(otherId);
      if (!other || otherId === id) return false;
      if (remove) return true;
      if (item.cat === other.cat) return false;
      if (item.cat === '连体裙' && ['上衣', '下装'].includes(other.cat)) return false;
      if (other.cat === '连体裙' && ['上衣', '下装'].includes(item.cat)) return false;
      return item.ownership !== 'wishlist' || other.ownership !== 'wishlist';
    });
    if (!remove) next.push(id);
    draft = {items: next, anchor: remove ? null : id, outfitId: null, mode: draft.mode};
    renderSelection();
  }
  mine.onclick = event => {
    const button = event.target.closest('[data-i]');
    if (button) toggleItem(button.dataset.i);
  };
  $('#selectedItems').onclick = event => {
    const button = event.target.closest('[data-remove]');
    if (button) toggleItem(button.dataset.remove);
  };
  $('#clearPicker').onclick = () => {
    draft = {items: [], anchor: null, outfitId: null, mode: draft.mode};
    renderSelection();
  };
  saved.onclick = event => {
    const button = event.target.closest('[data-o]');
    if (!button) return;
    const o = outfitById(button.dataset.o);
    if (!o) return refresh();
    draft = {items: o.items.filter(id => itemById(id)), outfitId: o.id, anchor: null, saved: true, mode: draft.mode};
    renderSelection();
  };

  function showPicker() {
    if (draft) return;
    const state = history.state;
    draft = state?.resumePicker && state.accountKey === LocalState.key && state.generation === LocalState.record.generation
      ? state.resumePicker : readSelection();
    if (state?.resumePicker) history.replaceState({inPageBack:true}, '');
    stage.hidden = true;
    page.hidden = false;
    document.title = '选衣服 · 衣先知';
    switchTab('mine');
    category = scene = '全部';
    for (const b of $$('[data-c]', page)) b.setAttribute('aria-pressed', b.dataset.c === '全部');
    refresh();
    mine.scrollTop = saved.scrollTop = 0;
    $('#pickerTitle').focus({preventScroll:true});
  }
  function syncRoute() {
    if (location.hash === '#pick') {
      if (!history.state?.inPageBack) {
        // A direct link also needs a fitting screen to go back to.
        history.replaceState(null, '', location.pathname + location.search);
        history.pushState({inPageBack:true}, '', '#pick');
      }
      showPicker();
    } else if (draft) {
      draft = null;
      page.hidden = true;
      stage.hidden = false;
      document.title = '穿搭 · 衣先知';
      mine.replaceChildren();
      saved.replaceChildren();
      $('#selectedItems').replaceChildren();
      openButton.focus({preventScroll:true});
    }
  }
  openButton.onclick = () => {
    history.pushState({inPageBack:true}, '', '#pick');
    syncRoute();
  };
  $('#cancelPicker').onclick = () => history.back();
  $('#confirmPicker').onclick = () => {
    if (!draft || LocalState.locked) return;
    const o = draft.saved && outfitById(draft.outfitId);
    if (draft.saved && (!o || !o.items.some(id => itemById(id)))) {
      toast('这套搭配已移除，请重新选择');
      refresh();
      return;
    }
    applySelection(draft, o);
    history.back();
  };
  $('#addToCloset').onclick = () => {
    history.replaceState({inPageBack:true, resumePicker:draft, accountKey:LocalState.key, generation:LocalState.record.generation}, '');
    AppNav.go('add-clothes.html?from=picker');
  };
  window.addEventListener('popstate', syncRoute);
  window.addEventListener('keydown', e => {
    if (draft && e.key === 'Escape' && !document.querySelector('dialog[open]')) history.back();
  });
  window.addEventListener('segments-updated', () => { if (draft) renderMine(); });
  syncRoute();
  return {refresh};
}
