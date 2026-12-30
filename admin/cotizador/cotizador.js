(() => {
  const $ = id => document.getElementById(id);
  const money = new Intl.NumberFormat('es-AR',{style:'currency',currency:'ARS'});
  const number = new Intl.NumberFormat('es-AR',{maximumFractionDigits:4});
  const date = new Intl.DateTimeFormat('es-AR',{dateStyle:'medium',timeZone:'America/Argentina/Buenos_Aires'});
  const escape = value => String(value ?? '').replace(/[&<>"']/g,c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const normalize = s => s.normalize('NFD').replace(/\p{Diacritic}/gu,'').toLowerCase();
  const displayMoney = value => value === null ? 'Sin precio' : money.format(value);
  const decimal = id => $(id).value === '' ? NaN : Number($(id).value);
  const key = 'forma.cotizador.v1';
  const manualFieldIds = new Set(['installationLabor','installationMaterials']);
  const fields = ['client','company','clientPhone','clientEmail','validity','conditions','itemOrder',...manualFieldIds];
  const options = ['showUnit','showArea','showPack','showCompute','showPhotos','showTotal'];
  const photos = (window.FORMA_PRODUCTS || []).flatMap(product => (product.gallery || []).map(photo => ({...photo,name:product.name,catalogId:product.id})))
    .filter(photo => /^\/?assets\/products\/public\/[\w.-]+\.(webp|png|jpe?g)$/i.test(photo.src))
    .map(photo => ({...photo,url:'../../'+photo.src.replace(/^\//,'')}));
  const compasRobleCeniza = {
    url:'roble-ceniza-compas.webp',
    name:'Piso SPC click · Línea Compás · Roble Ceniza',
    alt:'Línea Compás · Roble Ceniza · Trama de referencia de Vita Deko',
    kind:'Detalle de trama',
  };
  photos.push(compasRobleCeniza);
  let state = {catalog:[], source:'', items:[], fields:{}, options:{}, savedQuote:null, quoteDirty:true, firstNumber:null};
  try { state = {...state,...JSON.parse(localStorage.getItem(key) || '{}')}; } catch { /* Local storage can be unavailable. */ }
  for (const id of fields) $(id).value = state.fields[id] || '';
  $('itemOrder').value = state.fields.itemOrder === 'surface' ? 'surface' : 'entry';
  for (const id of options) $(id).checked = state.options[id] ?? true;
  if (state.firstNumber === null) {
    const legacyNumber = Number(state.fields.quoteNumber?.trim().match(/^\d+(?=\s|$)/)?.[0]);
    state.firstNumber = Number.isSafeInteger(legacyNumber) && legacyNumber > 0 ? legacyNumber : 1;
  }
  $('firstNumber').value = state.firstNumber;
  let pending = null;
  let archivedQuotes = [];
  let archiveBusy = false;
  let editCount = 0;

  const quoteNumber = number => String(number).padStart(4,'0');
  const revisionName = revision => revision === 0 ? 'Original' : `Rev. ${revision}`;
  const needsSave = () => !state.savedQuote || state.quoteDirty;

  function manualCharges() {
    return [
      {id:'installationLabor',label:'Mano de obra de montaje',billing:'1 servicio'},
      {id:'installationMaterials',label:'Materiales de montaje',billing:'1 lote'},
    ].map(charge => ({...charge,net:VitaEngine.round(decimal(charge.id))})).filter(charge => charge.net > 0);
  }

  const hasQuoteContent = () => state.items.length > 0 || manualCharges().length > 0;

  function updateQuoteControls() {
    const saved = state.savedQuote;
    $('quoteNumber').value = saved ? `${quoteNumber(saved.number)}${saved.revision ? ` · ${revisionName(saved.revision)}` : ''}` : '';
    $('saveQuote').textContent = saved ? 'Guardar revisión' : 'Guardar presupuesto';
    $('saveQuote').disabled = archiveBusy || !hasQuoteContent() || !needsSave();
    $('newQuote').disabled = archiveBusy;
    $('openQuote').disabled = archiveBusy || !$('historyQuote').value;
  }

  function save() {
    state.fields = Object.fromEntries(fields.map(id => [id,$(id).value]));
    state.options = Object.fromEntries(options.map(id => [id,$(id).checked]));
    try {
      localStorage.setItem(key,JSON.stringify(state));
      $('storageStatus').textContent = needsSave() ? 'Borrador guardado en este navegador.' : 'Versión guardada en el historial.';
    }
    catch { $('storageStatus').textContent = needsSave() ? 'El navegador no pudo conservar el borrador al cerrar.' : 'Versión guardada en el historial.'; }
    updateQuoteControls();
  }

  function changeQuote() {
    editCount++;
    state.quoteDirty = true;
    save();
  }

  function renderRevisions(previousRevision = null) {
    const selected = archivedQuotes.find(record => String(record.number) === $('historyQuote').value);
    $('historyRevision').innerHTML = selected ? Array.from({length:selected.revision+1},(_,i) => {
      const revision = selected.revision-i;
      return `<option value="${revision}">${revisionName(revision)}</option>`;
    }).join('') : '<option value="">Sin versiones</option>';
    if (previousRevision !== null && [...$('historyRevision').options].some(option => option.value === previousRevision)) {
      $('historyRevision').value = previousRevision;
    }
    updateQuoteControls();
  }

  function renderHistory() {
    const previous = $('historyQuote').value;
    const previousRevision = $('historyRevision').value;
    const search = normalize($('historySearch').value.trim());
    const matches = archivedQuotes.filter(record => normalize(`${quoteNumber(record.number)} ${record.client || ''} ${record.company || ''}`).includes(search));
    $('firstNumberLabel').hidden = archivedQuotes.length > 0;
    $('historyQuote').innerHTML = matches.length ? matches.map(record => {
      const client = [record.client,record.company].filter(Boolean).join(' · ');
      return `<option value="${record.number}">${quoteNumber(record.number)}${client ? ' · '+escape(client) : ''}</option>`;
    }).join('') : `<option value="">${search ? 'Sin coincidencias' : 'Sin presupuestos guardados'}</option>`;
    if (matches.some(record => String(record.number) === previous)) $('historyQuote').value = previous;
    renderRevisions($('historyQuote').value === previous ? previousRevision : null);
  }

  async function refreshHistory() {
    try { archivedQuotes = await FormaQuoteArchive.list(); renderHistory(); }
    catch { $('historyStatus').textContent = 'El historial no está disponible en este navegador.'; }
  }

  async function archiveCurrentQuote() {
    if (!needsSave()) return true;
    if (archiveBusy || !hasQuoteContent()) return false;
    archiveBusy = true;
    updateQuoteControls();
    const pendingEdit = editCount;
    try {
      const draft = structuredClone({fields:state.fields,options:state.options,items:state.items});
      const record = await FormaQuoteArchive.save(draft,state.savedQuote?.number ?? null,state.firstNumber);
      const {number,revision,savedAt} = record;
      state.savedQuote = {number,revision,savedAt};
      state.quoteDirty = pendingEdit !== editCount;
      save();
      $('historyStatus').textContent = `Presupuesto ${quoteNumber(number)} guardado. ${revisionName(revision)}.`;
      await refreshHistory();
      return !state.quoteDirty;
    } catch (error) {
      $('storageStatus').textContent = error.message || 'No se pudo guardar el presupuesto.';
      $('previewStatus').textContent = $('storageStatus').textContent;
      return false;
    } finally {
      archiveBusy = false;
      updateQuoteControls();
    }
  }

  async function openArchivedQuote() {
    if (archiveBusy || !$('historyQuote').value) return;
    if (hasQuoteContent() && needsSave() && !window.confirm('¿Abrir la versión guardada y reemplazar el borrador actual?')) return;
    archiveBusy = true;
    updateQuoteControls();
    try {
      const record = await FormaQuoteArchive.load(Number($('historyQuote').value),Number($('historyRevision').value));
      if (!record) throw new Error('Esa versión no está disponible.');
      const {number,revision,savedAt,draft} = record;
      state.savedQuote = {number,revision,savedAt};
      state.quoteDirty = false;
      state.items = draft.items;
      for (const id of fields) $(id).value = draft.fields[id] ?? '';
      for (const id of options) $(id).checked = draft.options[id] ?? true;
      save(); showQuote();
      $('historyStatus').textContent = `Abierto el presupuesto ${quoteNumber(number)} · ${revisionName(revision)}.`;
    } catch (error) { $('historyStatus').textContent = error.message; }
    finally { archiveBusy = false; updateQuoteControls(); }
  }

  function startNewQuote() {
    if (archiveBusy) return;
    if (hasQuoteContent() && needsSave() && !window.confirm('¿Empezar un presupuesto nuevo y reemplazar el borrador actual?')) return;
    state.savedQuote = null;
    state.items = [];
    for (const id of fields) if (id !== 'itemOrder') $(id).value = '';
    $('historyStatus').textContent = '';
    changeQuote(); showQuote();
  }

  const activeCatalog = () => !state.catalogImportFailed && state.catalog.length && state.catalog.every(p=>p.sourceVersion==='materiales-v1') ? state.catalog : [];
  function populateCatalog() {
    const current = activeCatalog();
    $('catalogStatus').textContent = current.length ? `${current.length} productos · ${state.source} · hoja Materiales` : 'Cargá la planilla vigente de FORMA (hoja Materiales). La lista rápida anterior no se utiliza para nuevas cotizaciones.';
    $('surface').innerHTML = '<option value="">Todas</option>'+[...new Set(current.map(p => p.surface))].sort().map(s => `<option>${escape(s)}</option>`).join('');
    $('productFields').disabled = !current.length;
    filterProducts();
  }

  $('upload').addEventListener('change',async event => {
    const file = event.target.files[0];
    if (!file) return;
    const input = event.target;
    input.disabled = true;
    pending = null;
    $('review').hidden = false;
    $('applyList').hidden = true;
    $('reviewDetails').hidden = true;
    $('reviewStatus').textContent = 'Leyendo y revisando el Excel…';
    try {
      const incoming = await VitaWorkbook.readCatalog(file);
      if (!incoming.length) throw new Error('La hoja Materiales no contiene productos.');
      const ids = new Set(incoming.map(p => p.id));
      if (ids.size !== incoming.length) throw new Error('Hay códigos de carga duplicados. Revisá la planilla.');
      const previous = new Map(state.catalog.map(p => [p.id,p]));
      const updated = incoming.filter(p => {
        const old = previous.get(p.id);
        return old && ['pieceNet','pieceGross','saleNet','saleGross','areaNet','areaGross','count','sale','coverageUnit','yieldPerPiece'].some(field => old[field] !== p[field]);
      });
      const added = incoming.filter(p => !previous.has(p.id));
      const removed = state.catalog.filter(p => !ids.has(p.id));
      const flagged = incoming.filter(p => p.issues.length);
      const notices = [
        ...flagged.map(p => `${p.name} · ${p.issues.join(' ')}`),
        ...updated.map(p => `Cambio de precio o presentación · ${p.name} · ${displayMoney(previous.get(p.id).saleGross)} → ${displayMoney(p.saleGross)} por presentación`),
        ...removed.map(p => `Ya no está en la lista · ${p.name}`),
        ...(state.catalog.length ? added.map(p => `Nuevo · ${p.name}`) : []),
      ];
      $('reviewStatus').textContent = `Lista actualizada: ${incoming.length} productos. ${flagged.length} con observaciones.` + (state.catalog.length ? ` ${updated.length} modificados, ${added.length} nuevos y ${removed.length} retirados.` : '');
      $('reviewList').innerHTML = notices.map(n => `<li>${escape(n)}</li>`).join('');
      $('reviewDetails').hidden = !notices.length;
      Object.assign(state,{catalog:incoming,source:file.name+(file.lastModified?' · archivo del '+date.format(new Date(file.lastModified)):''),catalogImportFailed:false});
      $('search').value = '';
      populateCatalog(); save(); showQuote();
    } catch (error) { state.catalogImportFailed=true; populateCatalog(); save(); $('reviewStatus').textContent = (error.message || 'No se pudo abrir el Excel.')+' No se usarán precios anteriores; volvé a cargar un Excel válido.'; }
    finally { input.value = ''; input.disabled = false; }
  });

  $('applyList').addEventListener('click',() => {
    if (!pending) return;
    Object.assign(state,pending);
    pending = null;
    $('review').hidden = true;
    $('search').value = '';
    populateCatalog();
    save();
  });

  function selected() { return activeCatalog().find(p => p.id === $('product').value); }

  function filterProducts() {
    const current = $('product').value;
    const term = normalize($('search').value.trim());
    const surface = $('surface').value;
    const found = activeCatalog().filter(p => (!surface || p.surface === surface) && normalize(`${p.name} ${p.code} ${p.colors} ${p.quality} ${p.measure}`).includes(term));
    $('product').innerHTML = `<option value="">${found.length ? 'Elegí un producto' : 'Sin productos para mostrar'}</option>` + found.map(p => `<option value="${escape(p.id)}">${escape(p.name)}${p.colors ? ' — '+escape(p.colors) : ''}</option>`).join('');
    if (found.some(p => p.id === current)) $('product').value = current;
    showProduct();
  }

  function showProduct() {
    const product = selected();
    $('photo').value = '';
    $('productNote').hidden = !product;
    $('productNote').textContent = product ? [product.code,...product.issues].filter(Boolean).join(' · ') : '';
    $('color').innerHTML = '<option value="">A definir</option>' + (product ? String(product.colors).split(/\s*·\s*/).filter(Boolean).map(c => `<option>${escape(c)}</option>`).join('') : '');
    $('prices').innerHTML = product ? [
      [product.sale === 'Rollo' ? 'Por rollo' : 'Por pieza',product.pieceNet,product.pieceGross,product.sale === 'Caja' || product.sale === 'Pack' ? 'Referencia por pieza' : 'Precio de venta'],
      [`Por ${product.coverageUnit || 'unidad'}`,product.areaNet,product.areaGross,'Referencia de la planilla'],
      [`Por ${product.sale.toLowerCase()}`,product.saleNet,product.saleGross,product.yieldPerPiece ? `${number.format(product.count * product.yieldPerPiece)} ${product.coverageUnit} por ${product.sale.toLowerCase()}` : `${product.count} elemento${product.count === 1 ? '' : 's'}`],
    ].map(([label,net,gross,detail]) => `<div class="price"><small>${escape(label)}</small><strong>${displayMoney(net)}${net !== null ? ' + IVA' : ''}</strong>${gross !== null ? `<small>${displayMoney(gross)} IVA incluido</small>` : ''}<small>${escape(detail)}</small></div>`).join('') : '';
    $('mode').options[1].textContent = product ? `Por ${product.sale.toLowerCase()}` : 'Presentación de venta';
    const display = $('quoteDisplay');
    display.options[2].textContent = product?.sale === 'Rollo' ? 'Precio por rollo' : 'Precio por unidad / pieza';
    display.options[2].disabled = !product || product.pieceNet === null;
    display.options[3].textContent = `Precio por ${product?.coverageUnit || 'm² / ml'}`;
    display.options[3].disabled = !product || product.areaNet === null;
    if (display.selectedOptions[0]?.disabled) display.value = 'total';
    previewPhoto();
    updateCalculation();
  }

  function formatCount(product, result) {
    const suffix = {Caja:'cajas',Pack:'packs',Rollo:'rollos',Unidad:'unidades'};
    return `${number.format(result.count)} ${result.count === 1 ? product.sale.toLowerCase() : suffix[product.sale]}`;
  }

  function scopeText(product,result) {
    const bill = formatCount(product,result);
    if (!result.targetUnit) return `${bill}${product.count > 1 ? ` (${number.format(product.count * result.count)} piezas)` : ''}`;
    return `${number.format(result.requested)} ${result.targetUnit} solicitados${result.waste ? ` · ${number.format(result.needed)} ${result.targetUnit} con merma` : ''} · ${bill} · ${number.format(result.coverage)} ${result.targetUnit} entregados`;
  }

  function requestedText(product,result) {
    if (result.targetUnit) return `${number.format(result.requested)} ${result.targetUnit}`;
    if (result.mode === 'piece') return `${number.format(result.requested)} ${result.requested === 1 ? 'pieza' : 'piezas'}`;
    return formatCount(product,{count:result.requested});
  }

  function linePrice(item) {
    const price = VitaEngine.quotePrice(item.product,item.result,item.displayMode);
    let billing;
    if (price.mode === 'total') billing = formatCount(item.product,item.result);
    else if (price.mode === 'exact' && item.result.targetUnit) billing = `${number.format(price.quantity)} ${price.unit}${item.result.waste ? ' con merma' : ''}`;
    else if (price.mode === 'exact' && item.result.mode === 'piece') billing = `${number.format(price.quantity)} ${price.quantity === 1 ? price.unit : `${price.unit}s`}`;
    else if (price.mode === 'exact') billing = formatCount(item.product,{count:price.quantity});
    else billing = `Por ${price.unit}`;
    return {...price,billing};
  }

  function displayOptions(item) {
    const {product} = item;
    const current = linePrice(item).mode;
    return [
      ['total','Presentación completa',true],
      ['exact','Necesidad exacta + merma',true],
      ['unit',product.sale === 'Rollo' ? 'Precio por rollo' : 'Precio por unidad / pieza',product.pieceNet !== null],
      ['area',`Precio por ${product.coverageUnit || 'm² / ml'}`,product.areaNet !== null],
    ].filter(([, ,available]) => available).map(([value,label]) => `<option value="${value}"${value === current ? ' selected' : ''}>${escape(label)}</option>`).join('');
  }

  function updateCalculation() {
    const mode = $('mode').value, product = selected();
    $('dimensions').hidden = !['room','linear'].includes(mode);
    $('widthLabel').hidden = mode === 'linear';
    $('quantityLabel').hidden = !$('dimensions').hidden;
    $('wasteLabel').hidden = !['area','room','linear'].includes(mode);
    $('addItem').disabled = true;
    $('calculation').hidden = !product;
    $('calculation').classList.remove('error');
    if (!product) return null;
    try {
      const result = VitaEngine.calculate(product,{mode,quantity:decimal('quantity'),length:decimal('length'),width:decimal('width'),waste:$('wasteLabel').hidden ? 0 : decimal('waste'),discount:decimal('discount')});
      const line = linePrice({product,result,displayMode:$('quoteDisplay').value});
      const suffix = ['unit','area'].includes(line.mode) ? ` · por ${escape(line.unit)}` : '';
      $('calculation').innerHTML = `<strong>${money.format(line.net)} sin IVA${suffix}</strong><p>${escape(scopeText(product,result))}</p>${line.mode === 'exact' ? `<small>Se cobrará ${escape(line.billing)}, sin redondear el importe a cajas completas.</small>` : ''}${result.discount ? `<small>${number.format(result.discount)}% de descuento</small>` : ''}`;
      $('addItem').disabled = false;
      return result;
    } catch (error) {
      $('calculation').classList.add('error');
      $('calculation').textContent = error.message;
      return null;
    }
  }

  function filterPhotos() {
    const term = normalize($('photoSearch').value.trim());
    const current = $('photo').value;
    const matches = photos.map((photo,index) => ({photo,index})).filter(({photo}) => !term || normalize(`${photo.name} ${photo.alt}`).includes(term));
    $('photo').innerHTML = '<option value="">Sugerir desde el catálogo</option>' + matches.map(({photo,index}) => `<option value="${index}">${escape(photo.name)} · ${escape(photo.kind || 'Foto')}</option>`).join('');
    if (matches.some(p => String(p.index) === current)) $('photo').value = current;
    previewPhoto();
  }

  function family(name) {
    const title = normalize(name);
    if (/perfil|terminacion|escalera|reductor/.test(title)) return;
    if (/esmerilado/.test(title)) return 'esmerilado';
    if (/machimbre pvc/.test(title)) return 'machimbre pvc';
    if (/placa.*piedra pu/.test(title)) return 'piedra pu';
    if (/placas? autoadhesivas?/.test(title)) return title.match(/\b(?:30|60)\s*x\s*60/)?.[0].replace(/\s/g,'');
    if (/piso.*listones|piso autoadhesivo simil madera/.test(title)) return 'piso autoadhesivo simil madera';
    if (/piso (?:sistema clic spc|spc (?:gris claro|beige) \/ caja)/.test(title)) return 'piso spc base';
    if (/piso spc/.test(title)) return 'piso spc premium';
    if (/rollo decorativo|rollo autoadhesivo simil marmol/.test(title)) return 'rollo simil marmol';
    return title.match(/\b(?:wpc interior|wpc exterior|cielorraso|placa uv|vinilo|alfombra|zocalo ps|papel espumado)\b/)?.[0];
  }

  function suggestPhoto(product,color) {
    if (!product || !color) return null;
    const title = normalize(product.name);
    const shadeName = normalize(color).trim();
    if (shadeName === 'roble ceniza' && /\bpiso spc click premium\b/.test(title) && /0[.,]183\s*[x×]\s*1[.,]22\b/.test(title)) {
      return compasRobleCeniza;
    }
    // The price list groups these variants under one row. The storefront has
    // a separate, verified ficha for each colour and supplier SKU.
    if (normalize(product.name).startsWith('revestimiento flexible autoadhesivo')) {
      const id = {
        'blanco rugoso':'rollo-piedra-flexible-autoadhesiva-blanco-rugoso-0-60-x3-mts-9b5112',
        'gris tavertino':'rollo-piedra-flexible-autoadhesiva-tiza-simil-cemento-0-60-x3-mts-54be40',
        'gris travertino':'rollo-piedra-flexible-autoadhesiva-tiza-simil-cemento-0-60-x3-mts-54be40',
        'beige':'wpc-autoadhesivo-beige-0-60-3-m-5d3785',
        'gris claro':'wpc-autoadhesivo-gris-claro-0-6-x-3-metros-79bab8',
        'gris oscuro':'wpc-autoadhesivo-gris-oscuro-0-6-x-3-metros-640f14',
        'marron claro':'wpc-autoadhesivo-marron-claro-0-60-3-m-8a0e76',
        'marron':'wpc-autoadhesivo-marron-oscuro-0-6-x-3-metros-b4d190',
        'marron oscuro':'wpc-autoadhesivo-marron-oscuro-0-6-x-3-metros-b4d190',
      }[normalize(color).trim()];
      if (id) {
        const gallery = photos.filter(photo => photo.catalogId === id && photo.association === 'exact');
        const photo = gallery.find(photo => /rollo|presentacion|detalle/i.test(normalize(photo.kind || ''))) || gallery[1] || gallery[0];
        if (photo) return {...photo,suggested:true};
      }
    }
    const type = family(product.name);
    if (!type) return null;
    const colorWords = value => normalize(value).replace(/\bsimil\b/g,'').replace(/\bnegra\b/g,'negro').replace(/\bblanca\b/g,'blanco').replace(/[^\p{L}\p{N}]+/gu,' ').trim();
    const shade = colorWords(color);
    if (!shade) return null;
    const measurement = value => value.match(/\b(\d[.,]\d{2})\s*m\s*$/i)?.[1].replace(',','.');
    const length = type === 'cielorraso' ? measurement(product.name) : null;
    const candidates = photos.filter(p => p !== compasRobleCeniza && family(p.name) === type && (!length || measurement(p.name) === length) && ` ${colorWords(p.name)} `.includes(` ${shade} `));
    const exact = candidates.find(p => colorWords(p.name).endsWith(` ${shade}`) && /detalle/i.test(p.kind));
    const photo = exact || candidates.find(p => /detalle/i.test(p.kind)) || candidates[0];
    return photo ? {...photo, suggested:true} : null;
  }

  function previewPhoto() {
    const photo = $('photo').value === '' ? suggestPhoto(selected(),$('color').value) : photos[Number($('photo').value)];
    $('photoPreview').innerHTML = photo ? `<img class="photo-thumb" src="${escape(photo.url)}" alt="${escape(photo.name)}">` : '';
    return photo;
  }

  $('compute').addEventListener('submit',event => {
    event.preventDefault();
    const result = updateCalculation(), product = selected();
    if (!result || !product) return;
    state.items.push({product:{...product},result,room:$('room').value.trim(),color:$('color').value,displayMode:$('quoteDisplay').value,photo:previewPhoto(),photoChosen:true});
    changeQuote();
    showQuote();
  });

  function totalsMarkup() {
    const results = state.items.map(item => {
      const price = linePrice(item);
      return price.mode === 'exact' ? {...item.result,net:price.net,gross:price.gross,tax:price.tax,discountValue:price.discountValue} : item.result;
    });
    const totals = VitaEngine.quoteTotals(results,manualCharges().map(charge => charge.net));
    return `${totals.discountValue ? `<span>Descuentos sin IVA</span><span>${money.format(totals.discountValue)}</span>` : ''}<span>Subtotal sin IVA</span><span>${money.format(totals.net)}</span><span>IVA</span><span>${money.format(totals.tax)}</span><strong>Total final</strong><strong>${money.format(totals.gross)}</strong>`;
  }

  function orderedItems() {
    const items = state.items.map((item,originalIndex) => ({item,originalIndex}));
    if ($('itemOrder').value !== 'surface') return items;

    const ranks = new Map([['piso',0],['pared',1],['cielorraso',2]]);
    const rank = ({item}) => ranks.get(normalize(String(item.product.surface ?? '')).trim()) ?? ranks.size;
    return items.sort((a,b) => rank(a) - rank(b) || a.originalIndex - b.originalIndex);
  }

  function showQuote() {
    const currentById = new Map(activeCatalog().map(p=>[p.id,p]));
    const stale = state.items.some(({product})=>{const current=currentById.get(product.id);return !current || ['pieceNet','pieceGross','saleNet','saleGross','areaNet','areaGross','count','yieldPerPiece'].some(k=>current[k]!==product[k]);});
    $('stalePrices').hidden = !stale;
    const productItems = orderedItems().map(({item,originalIndex},position) => {
      const {product,result,room,color,photo} = item;
      const line = linePrice(item);
      const suffix = ['unit','area'].includes(line.mode) ? ` · por ${escape(line.unit)}` : '';
      return `<article class="item"><h3>${escape(product.name)}</h3><button type="button" data-remove="${originalIndex}" aria-label="Quitar ítem ${position+1}">Quitar</button><p><small>${escape([room,color].filter(Boolean).join(' · '))}</small><br>${escape(scopeText(product,result))}</p><strong>${money.format(line.net)} sin IVA${suffix}</strong><label class="item-display">Cómo cotizar al cliente<select data-display-mode="${originalIndex}">${displayOptions(item)}</select></label><details class="item-photo"><summary>${photo ? 'Cambiar foto del producto' : 'Asignar foto al producto'}</summary><div data-photo-editor="${originalIndex}"></div></details></article>`;
    }).join('');
    const mountingItems = manualCharges().map(charge => `<article class="item manual-item"><div><h3>${escape(charge.label)}</h3><p><small>Importe ingresado manualmente</small></p></div><strong>${money.format(charge.net)} sin IVA</strong></article>`).join('');
    $('items').innerHTML = productItems || mountingItems ? productItems+mountingItems : '<p class="subtle">Agregá un producto o un costo de montaje para empezar el presupuesto.</p>';
    $('totals').innerHTML = hasQuoteContent() ? totalsMarkup() : '';
    $('printTop').disabled = $('printButton').disabled = !hasQuoteContent();
    $('clearQuote').hidden = !hasQuoteContent();
    updateQuoteControls();
  }

  function photoMarkup(photo) {
    const valid = photo && (photo.url === compasRobleCeniza.url || /^\.\.\/\.\.\/assets\/products\/public\/[\w.-]+\.(webp|png|jpe?g)$/i.test(photo.url) || /^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(photo.url));
    if (!valid) return '';
    return `<figure class="quote-photo"><img src="${escape(photo.url)}" alt=""></figure>`;
  }

  async function localPhoto(file) {
    if (!/^image\/(jpeg|png|webp)$/.test(file.type) || file.size > 8_000_000) {
      throw new Error('Elegí una imagen JPG, PNG o WebP de hasta 8 MB.');
    }
    const bitmap = await createImageBitmap(file);
    try {
      const scale = Math.min(1,1200/Math.max(bitmap.width,bitmap.height));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1,Math.round(bitmap.width*scale));
      canvas.height = Math.max(1,Math.round(bitmap.height*scale));
      const context = canvas.getContext('2d');
      context.fillStyle = '#fff';
      context.fillRect(0,0,canvas.width,canvas.height);
      context.drawImage(bitmap,0,0,canvas.width,canvas.height);
      return {url:canvas.toDataURL('image/jpeg',.8),alt:'Imagen adjunta de referencia',name:'Imagen adjunta'};
    } finally { bitmap.close(); }
  }

  function showPreview() {
    if (!hasQuoteContent()) return;
    const items = orderedItems().map(({item}) => item);
    const withPhotos = $('showPhotos').checked;
    const details = (item,index) => {
      const {product:p,result:r,room,color} = item;
      const line = linePrice(item);
      const references = [];
      const ref = (label,net) => [label,`${money.format(net)} + IVA`];
      if (room) references.push(['Ambiente',room]);
      if (color) references.push(['Color/trama',color]);
      if ($('showUnit').checked && line.mode !== 'unit' && p.pieceNet !== null) references.push(ref(p.sale === 'Rollo' ? 'Precio por rollo' : 'Precio por pieza',p.pieceNet));
      if ($('showPack').checked && line.mode === 'total' && ['Caja','Pack'].includes(p.sale)) references.push(ref(`Precio por presentación (${p.count} unidades${p.yieldPerPiece ? `, ${number.format(p.count*p.yieldPerPiece)} ${p.coverageUnit}` : ''})`,p.saleNet));
      if ($('showArea').checked && line.mode !== 'area' && p.areaNet !== null) references.push(ref(`Precio de referencia por ${p.coverageUnit || 'm² / ml'}`,p.areaNet));
      if ($('showCompute').checked) {
        references.push(['Solicitado por el cliente',requestedText(p,r)]);
        if (r.waste) references.push(['Con merma',`${number.format(r.needed)} ${r.targetUnit} (${number.format(r.waste)}%)`]);
        if (r.targetUnit && line.mode !== 'exact') references.push(['Cobertura entregada',`${number.format(r.coverage)} ${r.targetUnit}`]);
      }
      if (r.discount) references.push(['Descuento aplicado',`${number.format(r.discount)}%`]);
      const photo = withPhotos ? photoMarkup(item.photo) : '';
      const suffix = ['unit','area'].includes(line.mode) ? `<small>por ${escape(line.unit)}</small>` : '';
      return `<tr class="quote-item"><td><div class="quote-product${photo ? ' has-photo' : ''}">${photo}<div><strong>${index+1}. ${escape(p.name)}</strong><div class="quote-references">${references.map(([label,value])=>`<small><b>${escape(label)}:</b> ${escape(value)}</small>`).join('')}</div></div></div></td><td>${escape(line.billing)}</td><td>${money.format(line.net)}${suffix}</td></tr>`;
    };
    const contact = [$('clientPhone').value,$('clientEmail').value].filter(Boolean).map(escape).join(' · ');
    const client = $('client').value || $('company').value || 'Cliente';
    const missing = state.items.filter(item => !item.photo).length;
    $('previewStatus').textContent = withPhotos && missing ? `${missing} ${missing === 1 ? 'ítem sin foto. Asignala' : 'ítems sin foto. Asignalas'} desde el presupuesto.` : '';
    const quoteId = state.savedQuote ? `Presupuesto n.º ${escape($('quoteNumber').value)}${state.quoteDirty ? ' · Borrador de revisión' : ''}` : 'Borrador de presupuesto';
    const quoteDate = !needsSave() ? new Date(state.savedQuote.savedAt) : new Date();
    $('savePdf').textContent = needsSave() ? 'Guardar e imprimir / Guardar PDF' : 'Imprimir / Guardar como PDF';
    const rows = items.map(details);
    rows.push(...manualCharges().map((charge,index) => `<tr class="quote-item manual-quote-item"><td><strong>${items.length+index+1}. ${escape(charge.label)}</strong><small>Importe ingresado manualmente</small></td><td>${escape(charge.billing)}</td><td>${money.format(charge.net)}</td></tr>`));
    const terms = $('conditions').value ? `<p class="terms">${escape($('conditions').value)}</p>` : '';
    const totals = $('showTotal').checked ? `<div class="totals">${totalsMarkup()}</div>` : '';
    const summary = `<tr class="quote-summary"><td colspan="3">
      ${totals}${terms}
      <footer class="quote-signoff">
        <p>Gracias por consultar. Si querés revisar las cantidades o coordinar la entrega, escribime.</p>
        <div>
          <strong>Ezequiel</strong>
          <span>FORMA Revestimientos</span>
          <a href="https://wa.me/5492804874717">WhatsApp · +54 9 280 487-4717</a>
        </div>
      </footer>
    </td></tr>`;
    $('document').innerHTML = `<article class="print-doc">
      <header><div class="letterhead"><img src="../../assets/forma-logo.svg" alt="FORMA Revestimientos"><p>Puerto Madryn · Chubut<br>+54 9 280 487-4717<br>www.formarevestimientos.com.ar</p></div>
      <div class="client-heading"><h1>${escape(client)}</h1>${$('client').value && $('company').value ? `<p class="client-company">${escape($('company').value)}</p>` : ''}${contact ? `<p>${contact}</p>` : ''}<p class="quote-meta">${quoteId} · ${escape(date.format(quoteDate))}${$('validity').value ? ' · Vigencia: '+escape($('validity').value) : ''}</p></div></header>
      <table><thead><tr><th>Producto</th><th>Se factura</th><th>Precio sin IVA</th></tr></thead>
        <tbody>${rows.slice(0,-1).join('')}</tbody>
        <tbody class="quote-tail">${rows.at(-1)}${summary}</tbody>
      </table>
    </article>`;
    if (!$('preview').open) $('preview').showModal();
  }

  $('surface').addEventListener('change',filterProducts);
  $('search').addEventListener('input',filterProducts);
  $('product').addEventListener('change',showProduct);
  $('compute').addEventListener('input',updateCalculation);
  $('color').addEventListener('change',previewPhoto);
  $('photoSearch').addEventListener('input',filterPhotos);
  $('photo').addEventListener('change',previewPhoto);
  $('items').addEventListener('click',event => {
    const button = event.target.closest('[data-remove]');
    if (!button) return;
    state.items.splice(Number(button.dataset.remove),1);
    changeQuote(); showQuote();
  });
  $('items').addEventListener('change',event => {
    const select = event.target.closest('[data-display-mode]');
    if (!select) return;
    const item = state.items[Number(select.dataset.displayMode)];
    if (!item) return;
    item.displayMode = select.value;
    changeQuote(); showQuote();
  });
  $('items').addEventListener('toggle',event => {
    if (!event.target.matches('.item-photo[open]')) return;
    const editor = event.target.querySelector('[data-photo-editor]');
    if (editor.childElementCount) return;
    const item = state.items[Number(editor.dataset.photoEditor)];
    const current = photos.findIndex(photo => photo.url === item.photo?.url);
    const order = photos.map((photo,index) => ({photo,index}));
    const type = family(item.product.name);
    if (type) order.sort((a,b) => Number(family(b.photo.name) === type) - Number(family(a.photo.name) === type));
    editor.innerHTML = `<label>Foto del catálogo<select><option value="">Sin foto del catálogo</option>${order.map(({photo,index}) => `<option value="${index}"${index === current ? ' selected' : ''}>${escape(photo.name)} · ${escape(photo.kind || 'Foto')}</option>`).join('')}</select></label><label>Adjuntar imagen desde la computadora<input type="file" accept="image/jpeg,image/png,image/webp"></label><button type="button" class="plain remove-photo">Quitar foto</button><p class="subtle photo-status" role="status"></p><div class="item-photo-preview"></div>`;
    const select = editor.querySelector('select');
    const input = editor.querySelector('input');
    const status = editor.querySelector('.photo-status');
    const remove = editor.querySelector('.remove-photo');
    const paint = () => {
      editor.querySelector('.item-photo-preview').innerHTML = item.photo ? `<img class="photo-thumb" src="${escape(item.photo.url)}" alt="${escape(item.photo.alt || item.photo.name)}">` : '';
      remove.hidden = !item.photo;
    };
    const assign = photo => {
      item.photo = photo;
      item.photoChosen = true;
      item.photoSuppressed = !photo;
      event.target.querySelector('summary').textContent = item.photo ? 'Cambiar foto del producto' : 'Asignar foto al producto';
      paint(); changeQuote();
    };
    select.addEventListener('change',e => {
      status.textContent = '';
      assign(e.target.value === '' ? null : photos[Number(e.target.value)]);
    });
    remove.addEventListener('click',() => { select.value = ''; status.textContent = ''; assign(null); });
    input.addEventListener('change',async () => {
      const file = input.files[0];
      if (!file) return;
      input.disabled = select.disabled = remove.disabled = true;
      status.textContent = '';
      try {
        const photo = await localPhoto(file);
        if (!editor.isConnected) return;
        select.value = '';
        assign(photo);
        status.textContent = 'Imagen agregada al producto.';
      } catch (error) { status.textContent = error.message || 'No se pudo leer la imagen.'; }
      finally { input.value = ''; input.disabled = select.disabled = remove.disabled = false; }
    });
    paint();
  },true);
  $('clearQuote').addEventListener('click',() => { if (window.confirm('¿Vaciar los productos y costos de montaje del presupuesto?')) { state.items = []; for (const id of manualFieldIds) $(id).value = ''; changeQuote(); showQuote(); } });
  $('newQuote').addEventListener('click',startNewQuote);
  $('saveQuote').addEventListener('click',archiveCurrentQuote);
  $('openQuote').addEventListener('click',openArchivedQuote);
  $('historySearch').addEventListener('input',renderHistory);
  $('historyQuote').addEventListener('change',() => renderRevisions());
  $('quoteHistory').addEventListener('toggle',() => { if ($('quoteHistory').open) refreshHistory(); });
  $('firstNumber').addEventListener('input',() => { state.firstNumber = Number($('firstNumber').value); save(); });
  $('printTop').addEventListener('click',showPreview);
  $('printButton').addEventListener('click',showPreview);
  $('closePreview').addEventListener('click',() => $('preview').close());
  $('savePdf').addEventListener('click',async () => {
    $('savePdf').disabled = true;
    try {
      if (!await archiveCurrentQuote()) return;
      showPreview();
      await Promise.allSettled([...$('document').querySelectorAll('img')].map(img => img.decode()));
      window.print();
    } finally { $('savePdf').disabled = false; }
  });
  for (const id of [...fields,...options]) {
    if (id !== 'itemOrder') $(id).addEventListener('input',() => { changeQuote(); if (manualFieldIds.has(id)) showQuote(); });
  }
  $('itemOrder').addEventListener('change',() => { changeQuote(); showQuote(); });
  for (const item of state.items) {
    if (needsSave() && (!item.photo || item.photo.suggested) && !item.photoSuppressed) item.photo = suggestPhoto(item.product,item.color);
  }
  populateCatalog(); filterPhotos(); showQuote();
  refreshHistory();
})();
