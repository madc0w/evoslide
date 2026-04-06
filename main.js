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

	// Morph using correspondence points if available, otherwise simple display
	if (upper === lower || t < 0.001) {
		drawImageFitted(upper);
	} else if (t > 0.999) {
		drawImageFitted(lower);
	} else {
		morphImages(upper, lower, t);
	}

	// Show ancestor name (snap to whichever keyframe has more weight)
	ancestorNameEl.textContent = t < 0.5 ? upper.name : lower.name;
}

// ── Morph engine ──

function getMorphKey(a, b) {
	return a.imageUrl + '|' + b.imageUrl;
}

const CORNER_POINTS = [
	[0, 0],
	[1, 0],
	[0, 1],
	[1, 1],
	[0.5, 0],
	[0.5, 1],
	[0, 0.5],
	[1, 0.5],
];
const NUM_CORNERS = CORNER_POINTS.length;

// Cache triangulations per pair
const triCache = {};

function getTriangulation(key, pointsA) {
	if (triCache[key]) return triCache[key];
	const tris = delaunay(pointsA);
	triCache[key] = tris;
	return tris;
}

function fitRect(iw, ih, maxW, maxH) {
	const imgAspect = iw / ih;
	const areaAspect = maxW / maxH;
	if (imgAspect > areaAspect) {
		return { w: maxW, h: maxW / imgAspect };
	}
	return { w: maxH * imgAspect, h: maxH };
}

function morphImages(a, b, t) {
	if (!a.img || !b.img) {
		drawImageFitted(t < 0.5 ? a : b);
		return;
	}

	const key = getMorphKey(a, b);
	const morphData =
		typeof MORPH_POINTS !== 'undefined' ? MORPH_POINTS[key] : null;

	if (!morphData || !morphData.points || morphData.points.length === 0) {
		// No correspondence data — simple cross-dissolve as fallback
		drawImageFitted(a);
		ctx.save();
		ctx.globalAlpha = t;
		drawImageFitted(b);
		ctx.restore();
		return;
	}

	// Build point arrays: corners + user points (all normalised 0-1)
	const ptsA = CORNER_POINTS.map((p) => [...p]);
	const ptsB = CORNER_POINTS.map((p) => [...p]);
	for (const p of morphData.points) {
		ptsA.push([p.ax, p.ay]);
		ptsB.push([p.bx, p.by]);
	}

	// Interpolated points for intermediate frame
	const ptsMid = ptsA.map((pa, i) => [
		pa[0] * (1 - t) + ptsB[i][0] * t,
		pa[1] * (1 - t) + ptsB[i][1] * t,
	]);

	// Triangulate based on the A-side points (cached)
	const tris = getTriangulation(key, ptsA);
	if (tris.length === 0) {
		drawImageFitted(t < 0.5 ? a : b);
		return;
	}

	// Compute display rectangle
	const cw = canvas.width;
	const ch = canvas.height;
	const maxW = cw * 0.85;
	const maxH = ch * 0.85;
	const rA = fitRect(a.img.width, a.img.height, maxW, maxH);
	const rB = fitRect(b.img.width, b.img.height, maxW, maxH);
	const dw = rA.w + (rB.w - rA.w) * t;
	const dh = rA.h + (rB.h - rA.h) * t;
	const dx = (cw - dw) / 2;
	const dy = (ch - dh) / 2;

	// We render into two offscreen canvases, then blend
	const offA = getMorphCanvas('_morphA', Math.ceil(dw), Math.ceil(dh));
	const offB = getMorphCanvas('_morphB', Math.ceil(dw), Math.ceil(dh));
	const octxA = offA.getContext('2d');
	const octxB = offB.getContext('2d');
	octxA.clearRect(0, 0, offA.width, offA.height);
	octxB.clearRect(0, 0, offB.width, offB.height);

	// Warp image A → intermediate mesh
	renderWarpedTriangles(
		octxA,
		a.img,
		tris,
		ptsA,
		ptsMid,
		offA.width,
		offA.height,
	);
	// Warp image B → intermediate mesh
	renderWarpedTriangles(
		octxB,
		b.img,
		tris,
		ptsB,
		ptsMid,
		offB.width,
		offB.height,
	);

	// Composite: A*(1-t) + B*t onto main canvas
	ctx.save();
	ctx.globalAlpha = 1 - t;
	ctx.drawImage(offA, dx, dy);
	ctx.globalAlpha = t;
	ctx.drawImage(offB, dx, dy);
	ctx.restore();
}

const _morphCanvases = {};
function getMorphCanvas(name, w, h) {
	if (
		!_morphCanvases[name] ||
		_morphCanvases[name].width !== w ||
		_morphCanvases[name].height !== h
	) {
		const c = document.createElement('canvas');
		c.width = w;
		c.height = h;
		_morphCanvases[name] = c;
	}
	return _morphCanvases[name];
}

function renderWarpedTriangles(tctx, img, tris, srcPts, dstPts, cw, ch) {
	const iw = img.width;
	const ih = img.height;

	for (const [i0, i1, i2] of tris) {
		// Source: normalised → image pixel coords
		const sx0 = srcPts[i0][0] * iw,
			sy0 = srcPts[i0][1] * ih;
		const sx1 = srcPts[i1][0] * iw,
			sy1 = srcPts[i1][1] * ih;
		const sx2 = srcPts[i2][0] * iw,
			sy2 = srcPts[i2][1] * ih;

		// Dest: normalised → canvas pixel coords
		const dx0 = dstPts[i0][0] * cw,
			dy0 = dstPts[i0][1] * ch;
		const dx1 = dstPts[i1][0] * cw,
			dy1 = dstPts[i1][1] * ch;
		const dx2 = dstPts[i2][0] * cw,
			dy2 = dstPts[i2][1] * ch;

		drawTexturedTriangle(
			tctx,
			img,
			sx0,
			sy0,
			sx1,
			sy1,
			sx2,
			sy2,
			dx0,
			dy0,
			dx1,
			dy1,
			dx2,
			dy2,
		);
	}
}

function drawTexturedTriangle(
	tctx,
	img,
	sx0,
	sy0,
	sx1,
	sy1,
	sx2,
	sy2,
	dx0,
	dy0,
	dx1,
	dy1,
	dx2,
	dy2,
) {
	// Compute affine: source triangle → dest triangle
	const det = (sx0 - sx2) * (sy1 - sy2) - (sx1 - sx2) * (sy0 - sy2);
	if (Math.abs(det) < 1e-6) return;

	const a = ((dx0 - dx2) * (sy1 - sy2) - (dx1 - dx2) * (sy0 - sy2)) / det;
	const b = ((dx1 - dx2) * (sx0 - sx2) - (dx0 - dx2) * (sx1 - sx2)) / det;
	const e = dx0 - a * sx0 - b * sy0;
	const c = ((dy0 - dy2) * (sy1 - sy2) - (dy1 - dy2) * (sy0 - sy2)) / det;
	const d = ((dy1 - dy2) * (sx0 - sx2) - (dy0 - dy2) * (sx1 - sx2)) / det;
	const f = dy0 - c * sx0 - d * sy0;

	tctx.save();

	// Slightly expand clip triangle to avoid seam gaps
	const cx = (dx0 + dx1 + dx2) / 3;
	const cy = (dy0 + dy1 + dy2) / 3;
	const expand = 0.6;
	const ex0 = dx0 + ((dx0 - cx) * expand) / Math.hypot(dx0 - cx, dy0 - cy || 1);
	const ey0 = dy0 + ((dy0 - cy) * expand) / Math.hypot(dx0 - cx, dy0 - cy || 1);
	const ex1 = dx1 + ((dx1 - cx) * expand) / Math.hypot(dx1 - cx, dy1 - cy || 1);
	const ey1 = dy1 + ((dy1 - cy) * expand) / Math.hypot(dx1 - cx, dy1 - cy || 1);
	const ex2 = dx2 + ((dx2 - cx) * expand) / Math.hypot(dx2 - cx, dy2 - cy || 1);
	const ey2 = dy2 + ((dy2 - cy) * expand) / Math.hypot(dx2 - cx, dy2 - cy || 1);

	tctx.beginPath();
	tctx.moveTo(ex0, ey0);
	tctx.lineTo(ex1, ey1);
	tctx.lineTo(ex2, ey2);
	tctx.closePath();
	tctx.clip();

	tctx.setTransform(a, c, b, d, e, f);
	tctx.drawImage(img, 0, 0);
	tctx.restore();
}

// ── Delaunay triangulation (Bowyer-Watson) ──

function delaunay(points) {
	const n = points.length;
	if (n < 3) return [];

	const coords = points.map((p) => ({ x: p[0], y: p[1] }));

	// Super-triangle
	coords.push({ x: -10, y: -10 }, { x: 10, y: -10 }, { x: 0, y: 10 });
	const si0 = n,
		si1 = n + 1,
		si2 = n + 2;

	let triangles = [{ a: si0, b: si1, c: si2 }];

	for (let i = 0; i < n; i++) {
		const px = coords[i].x,
			py = coords[i].y;
		const bad = [];
		const good = [];

		for (const tri of triangles) {
			if (inCircumcircle(coords, tri, px, py)) {
				bad.push(tri);
			} else {
				good.push(tri);
			}
		}

		const edges = [];
		for (const tri of bad) {
			const te = [
				[tri.a, tri.b],
				[tri.b, tri.c],
				[tri.c, tri.a],
			];
			for (const [ea, eb] of te) {
				const shared = bad.some(
					(other) => other !== tri && hasEdge(other, ea, eb),
				);
				if (!shared) edges.push([ea, eb]);
			}
		}

		triangles = good;
		for (const [ea, eb] of edges) {
			triangles.push({ a: i, b: ea, c: eb });
		}
	}

	return triangles
		.filter((t) => t.a < n && t.b < n && t.c < n)
		.map((t) => [t.a, t.b, t.c]);
}

function hasEdge(tri, a, b) {
	const v = [tri.a, tri.b, tri.c];
	return v.includes(a) && v.includes(b);
}

function inCircumcircle(coords, tri, px, py) {
	const ax = coords[tri.a].x,
		ay = coords[tri.a].y;
	const bx = coords[tri.b].x,
		by = coords[tri.b].y;
	const cx = coords[tri.c].x,
		cy = coords[tri.c].y;

	const d = 2 * (ax * (by - cy) + bx * (cy - ay) + cx * (ay - by));
	if (Math.abs(d) < 1e-12) return false;
	const ux =
		((ax * ax + ay * ay) * (by - cy) +
			(bx * bx + by * by) * (cy - ay) +
			(cx * cx + cy * cy) * (ay - by)) /
		d;
	const uy =
		((ax * ax + ay * ay) * (cx - bx) +
			(bx * bx + by * by) * (ax - cx) +
			(cx * cx + cy * cy) * (bx - ax)) /
		d;
	const r2 = (ax - ux) * (ax - ux) + (ay - uy) * (ay - uy);
	const dist2 = (px - ux) * (px - ux) + (py - uy) * (py - uy);
	return dist2 < r2;
}

function drawImageFitted(kf) {
	if (!kf.img) {
		drawPlaceholder(kf);
		return;
	}
	const r = fitRect(
		kf.img.width,
		kf.img.height,
		canvas.width * 0.85,
		canvas.height * 0.85,
	);
	const dx = (canvas.width - r.w) / 2;
	const dy = (canvas.height - r.h) / 2;
	ctx.drawImage(kf.img, dx, dy, r.w, r.h);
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
