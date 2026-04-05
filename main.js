let canvas, ctx;
let slider, yearLabel, speciesSelect, ancestorNameEl, loadingIndicator;
let keyframes = [];
let loadedCount = 0;
let totalCount = 0;

function init() {
	canvas = document.getElementById('canvas');
	ctx = canvas.getContext('2d');
	slider = document.getElementById('slider');
	yearLabel = document.getElementById('year-label');
	speciesSelect = document.getElementById('species-select');
	ancestorNameEl = document.getElementById('ancestor-name');
	loadingIndicator = document.getElementById('loading-indicator');

	populateDropdown();
	resizeCanvas();
	loadSpecies(speciesSelect.value);

	slider.addEventListener('input', render);
	speciesSelect.addEventListener('change', () =>
		loadSpecies(speciesSelect.value),
	);
	window.addEventListener('resize', () => {
		resizeCanvas();
		render();
	});
}

function populateDropdown() {
	for (const name of Object.keys(SPECIES_DATA)) {
		const opt = document.createElement('option');
		opt.value = name;
		opt.textContent = name;
		speciesSelect.appendChild(opt);
	}
}

function resizeCanvas() {
	canvas.width = canvas.clientWidth;
	canvas.height = canvas.clientHeight;
}

function sliderToYears(v) {
	// v=0 (left) → 10^9 = 1 billion years
	// v=1000 (right) → 10^4 = 10,000 years
	return Math.pow(10, 4 + (5 * (1000 - v)) / 1000);
}

function formatYears(y) {
	if (y >= 1e9) {
		const n = y / 1e9;
		return (
			(n >= 10 ? Math.round(n) : n.toFixed(1).replace(/\.0$/, '')) + ' billion'
		);
	}
	if (y >= 1e6) {
		const n = y / 1e6;
		return (
			(n >= 10 ? Math.round(n) : n.toFixed(1).replace(/\.0$/, '')) + ' million'
		);
	}
	if (y >= 1e3) {
		const n = y / 1e3;
		return (
			(n >= 10 ? Math.round(n) : n.toFixed(1).replace(/\.0$/, '')) + ' thousand'
		);
	}
	return Math.round(y).toLocaleString();
}

function loadSpecies(species) {
	const data = SPECIES_DATA[species];
	if (!data) return;

	// Sort keyframes by yearsAgo descending (oldest first)
	keyframes = data.keyframes
		.map((kf) => ({ ...kf, img: null, loaded: false, failed: false }))
		.sort((a, b) => b.yearsAgo - a.yearsAgo);

	loadedCount = 0;
	totalCount = keyframes.length;
	loadingIndicator.classList.remove('hidden');
	loadingIndicator.textContent = `Loading images...`;

	keyframes.forEach((kf) => {
		const img = new Image();
		img.onload = () => {
			kf.img = img;
			kf.loaded = true;
			onImageLoaded();
		};
		img.onerror = () => {
			kf.loaded = true;
			kf.failed = true;
			onImageLoaded();
		};
		img.src = kf.imageUrl;
	});
	render();
}

function onImageLoaded() {
	loadedCount++;
	if (loadedCount < totalCount) {
		loadingIndicator.textContent = `Loading images... (${loadedCount}/${totalCount})`;
	} else {
		loadingIndicator.classList.add('hidden');
	}
	render();
}

function render() {
	const yearsAgo = sliderToYears(Number(slider.value));
	yearLabel.textContent = formatYears(yearsAgo) + ' years ago';

	ctx.clearRect(0, 0, canvas.width, canvas.height);
	if (keyframes.length === 0) return;

	// Find bracketing keyframes (sorted oldest-first: [1B, 530M, ..., 100])
	let upperIdx = 0;
	let lowerIdx = keyframes.length - 1;

	for (let i = 0; i < keyframes.length - 1; i++) {
		if (
			yearsAgo <= keyframes[i].yearsAgo &&
			yearsAgo >= keyframes[i + 1].yearsAgo
		) {
			upperIdx = i;
			lowerIdx = i + 1;
			break;
		}
	}

	// Edge cases: beyond range
	if (yearsAgo >= keyframes[0].yearsAgo) {
		upperIdx = 0;
		lowerIdx = 0;
	}
	if (yearsAgo <= keyframes[keyframes.length - 1].yearsAgo) {
		upperIdx = keyframes.length - 1;
		lowerIdx = keyframes.length - 1;
	}

	const upper = keyframes[upperIdx];
	const lower = keyframes[lowerIdx];

	// Blend factor: 0 = show upper (older), 1 = show lower (newer)
	let t = 0;
	if (upper !== lower) {
		const logY = Math.log10(yearsAgo);
		const logU = Math.log10(upper.yearsAgo);
		const logL = Math.log10(lower.yearsAgo);
		t = (logU - logY) / (logU - logL);
		t = Math.max(0, Math.min(1, t));
	}

	// Draw base image at full alpha, then overlay the other fading in
	drawImage(upper, 1.0);
	if (t > 0.001) {
		drawImage(lower, t);
	}

	// Show ancestor name (snap to whichever keyframe has more weight)
	ancestorNameEl.textContent = t < 0.5 ? upper.name : lower.name;
}

function drawImage(kf, alpha) {
	if (alpha <= 0) return;
	ctx.save();
	ctx.globalAlpha = alpha;

	if (kf.img) {
		const iw = kf.img.width;
		const ih = kf.img.height;
		const imgAspect = iw / ih;
		const canAspect = canvas.width / canvas.height;

		let dw, dh;
		if (imgAspect > canAspect) {
			dw = canvas.width * 0.85;
			dh = dw / imgAspect;
		} else {
			dh = canvas.height * 0.85;
			dw = dh * imgAspect;
		}

		const dx = (canvas.width - dw) / 2;
		const dy = (canvas.height - dh) / 2;
		ctx.drawImage(kf.img, dx, dy, dw, dh);
	} else {
		drawPlaceholder(kf);
	}

	ctx.restore();
}

function drawPlaceholder(kf) {
	const w = canvas.width * 0.5;
	const h = canvas.height * 0.5;
	const x = (canvas.width - w) / 2;
	const y = (canvas.height - h) / 2;

	const grad = ctx.createLinearGradient(x, y, x + w, y + h);
	grad.addColorStop(0, '#181828');
	grad.addColorStop(1, '#101020');
	ctx.fillStyle = grad;
	ctx.beginPath();
	ctx.roundRect(x, y, w, h, 8);
	ctx.fill();

	ctx.strokeStyle = '#2a2a3a';
	ctx.lineWidth = 1;
	ctx.beginPath();
	ctx.roundRect(x, y, w, h, 8);
	ctx.stroke();

	ctx.fillStyle = '#556';
	ctx.font = '22px Georgia, serif';
	ctx.textAlign = 'center';
	ctx.textBaseline = 'middle';
	ctx.fillText(kf.name, canvas.width / 2, canvas.height / 2);

	if (!kf.loaded) {
		ctx.font = '13px sans-serif';
		ctx.fillStyle = '#334';
		ctx.fillText('loading...', canvas.width / 2, canvas.height / 2 + 30);
	}
}
