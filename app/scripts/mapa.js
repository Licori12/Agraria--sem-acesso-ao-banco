const urlN8n = "http://localhost:5678/webhook/bd9c30cd-11b8-4bb7-a339-27de688f15c7";
const urlN8nJanelas = "http://localhost:5678/webhook/janelas-zarc-cevada";
const urlN8nMunicipios = "http://localhost:5678/webhook/municipios-zarc-cevada";
const CULTURA = "cevada";

const months = [
    { key: "jan", label: "Jan" },
    { key: "fev", label: "Fev" },
    { key: "mar", label: "Mar" },
    { key: "abr", label: "Abr" },
    { key: "mai", label: "Mai" },
    { key: "jun", label: "Jun" },
    { key: "jul", label: "Jul" },
    { key: "ago", label: "Ago" },
    { key: "set", label: "Set" },
    { key: "out", label: "Out" },
    { key: "nov", label: "Nov" },
    { key: "dez", label: "Dez" },
];

const state = {
    analyses: [],
    currentChart: null,
    activePopup: null,
    activeSlide: 0,
    selectedLatLng: null,
    lastWindowData: null,
    regionalResults: [],
    regionalMarkers: new Map(),
};

const brazilBounds = L.latLngBounds(
    L.latLng(-33.75, -73.99),
    L.latLng(5.27, -34.79)
);

const map = L.map("map", {
    zoomControl: false,
    preferCanvas: true,
    maxBounds: brazilBounds.pad(0.08),
    maxBoundsViscosity: 0.86,
});

L.control.zoom({ position: "bottomright" }).addTo(map);

const baseLight = L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
    maxZoom: 19,
    attribution: "&copy; OpenStreetMap",
}).addTo(map);

const baseTopo = L.tileLayer("https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png", {
    maxZoom: 17,
    attribution: "&copy; OpenTopoMap",
});

const zonesLayer = L.layerGroup().addTo(map);
const markerLayer = L.layerGroup().addTo(map);
const regionalLayer = L.layerGroup().addTo(map);

map.fitBounds(brazilBounds);

L.control.layers(
    { "Mapa": baseLight, "Relevo": baseTopo },
    { "Zonas de cevada": zonesLayer, "Pontos analisados": markerLayer, "Ranking regional": regionalLayer },
    { position: "bottomright", collapsed: true }
).addTo(map);

const menuToggle = document.getElementById("menuToggle");
const carouselTrack = document.getElementById("carouselTrack");
const tabButtons = document.querySelectorAll(".tab-button");
const searchForm = document.getElementById("searchForm");
const citySearch = document.getElementById("citySearch");
const searchButton = document.getElementById("searchButton");
const locateButton = document.getElementById("locateButton");
const clearButton = document.getElementById("clearButton");
const fitButton = document.getElementById("fitButton");
const exportButton = document.getElementById("exportButton");
const safraInput = document.getElementById("safra");
const anoPlantioInput = document.getElementById("anoPlantio");
const grupoCultivarInput = document.getElementById("grupoCultivar");
const soloAdInput = document.getElementById("soloAd");
const codManejoInput = document.getElementById("codManejo");
const janelaPlantioInput = document.getElementById("janelaPlantio");
const historyList = document.getElementById("historyList");
const toast = document.getElementById("toast");
const regionalForm = document.getElementById("regionalForm");
const regionalSubmit = document.getElementById("regionalSubmit");
const regionalUfInput = document.getElementById("regionalUf");
const regionalSafraInput = document.getElementById("regionalSafra");
const regionalAnoPlantioInput = document.getElementById("regionalAnoPlantio");
const regionalGrupoCultivarInput = document.getElementById("regionalGrupoCultivar");
const regionalSoloAdInput = document.getElementById("regionalSoloAd");
const regionalCodManejoInput = document.getElementById("regionalCodManejo");
const regionalRiscoMaxInput = document.getElementById("regionalRiscoMax");

function setMenu(open) {
    document.body.classList.toggle("menu-open", open);
    menuToggle.setAttribute("aria-expanded", String(open));
    setTimeout(() => map.invalidateSize(), 290);
}

function setSlide(index) {
    state.activeSlide = index;
    carouselTrack.style.transform = `translateX(-${index * 100}%)`;
    tabButtons.forEach((button) => {
        button.classList.toggle("active", Number(button.dataset.slide) === index);
    });
}

menuToggle.addEventListener("click", () => {
    setMenu(!document.body.classList.contains("menu-open"));
});

tabButtons.forEach((button) => {
    button.addEventListener("click", () => setSlide(Number(button.dataset.slide)));
});

function showToast(message) {
    toast.textContent = message;
    toast.classList.add("visible");
    window.clearTimeout(showToast.timer);
    showToast.timer = window.setTimeout(() => toast.classList.remove("visible"), 3200);
}

function normalizeStatus(status) {
    return String(status || "").trim().toUpperCase();
}

function toNumber(value, fallback = 0) {
    if (value === null || value === undefined || value === "") return fallback;
    const number = Number(value);
    return Number.isFinite(number) ? number : fallback;
}

function buildMonthlySeries(data, prefix, legacyKey) {
    const fieldValues = months.map((month) => toNumber(data[`${prefix}_${month.key}`], NaN));
    const hasFieldValues = fieldValues.some(Number.isFinite);
    if (hasFieldValues) return fieldValues;

    if (Array.isArray(data[legacyKey])) {
        return months.map((_, index) => toNumber(data[legacyKey][index], NaN));
    }

    return months.map(() => NaN);
}

function normalizeClimateData(data) {
    if (!data) return null;
    const normalized = { ...data };
    normalized.grafico_temp = buildMonthlySeries(normalized, "temp", "grafico_temp");
    normalized.grafico_chuva = buildMonthlySeries(normalized, "chuva", "grafico_chuva");
    return normalized;
}

function normalizeWebhookResponse(resposta) {
    if (Array.isArray(resposta)) {
        resposta = resposta[0];
    }

    const data = resposta?.json || resposta?.body || resposta?.data || resposta;

    if (typeof data === "string") {
        try {
            return JSON.parse(data);
        } catch {
            return { laudo_tecnico: data };
        }
    }

    return data;
}

function normalizarRespostaN8n(resposta) {
    return normalizeWebhookResponse(resposta);
}

function getLaudo(data) {
    return getAiText(
        data?.laudo_tecnico ||
        data?.justificativa_ia ||
        data?.justificativa ||
        data?.mensagem_zarc ||
        data?.motivo_inaptidao
    ) || "Sem justificativa retornada pelo servidor.";
}

function formatarZarc(data) {
    if (data.risco_zarc === null || data.risco_zarc === undefined || data.risco_zarc === "") {
        return "Fora do zoneamento";
    }

    const risk = String(data.risco_zarc).trim();
    return risk.includes("%") ? `ZARC ${risk}` : `ZARC ${risk}%`;
}

function corPorStatus(data) {
    const cor = String(data.cor_mapa || "").toLowerCase();

    if (cor === "verde") return "#2ecc71";
    if (cor === "amarelo") return "#f1c40f";
    if (cor === "laranja") return "#e67e22";
    if (cor === "vermelho") return "#e74c3c";
    if (/^#[0-9a-f]{6}$/i.test(cor)) return cor;

    const risco = parseFloat(String(data.risco_zarc).replace("%", ""));
    if (risco === 20) return "#2ecc71";
    if (risco === 30) return "#f1c40f";
    if (risco === 40) return "#e67e22";
    if (data.risco_zarc === null || data.risco_zarc === undefined || normalizeStatus(data.status_final).includes("NAO")) return "#e74c3c";

    return "#7f8c8d";
}

function statusLabel(status) {
    const labels = {
        VIAVEL: "Viável",
        VIAVEL_COM_ATENCAO: "Viável com atenção",
        RESTRITO: "Restrito",
        NAO_RECOMENDADO: "Não recomendado",
        APTA: "Apta",
        APTO: "Apto",
        INAPTA: "Inapta",
        NAO_APTA: "Não apta",
        "NÃO_APTA": "Não apta",
    };

    return labels[normalizeStatus(status)] || status || "Sem status";
}

function statusFinalLabel(data) {
    return statusLabel(data.status_final || data.status_aptidao);
}

function hasMonthlyClimate(data) {
    return [data.grafico_temp, data.grafico_chuva].some((values) =>
        Array.isArray(values) && values.some((value) => Number.isFinite(toNumber(value, NaN)))
    );
}

function monthIndexFromKey(key) {
    const index = months.findIndex((month) => month.key === String(key || "").toLowerCase());
    return index >= 0 ? index : -1;
}

function referencePlantingMonthIndex(data) {
    const fromBackend = monthIndexFromKey(data?.mes_referencia_plantio || data?.mes_consulta);
    if (fromBackend >= 0) return fromBackend;

    const date = new Date(data?.data_plantio);
    if (!Number.isNaN(date.getTime())) return date.getUTCMonth();

    return 5;
}

function cycleMonthIndexes(data) {
    const cycleKeys = Array.isArray(data?.ciclo_climatico_meses_array)
        ? data.ciclo_climatico_meses_array
        : [];
    const indexes = cycleKeys
        .map(monthIndexFromKey)
        .filter((index) => index >= 0);

    if (indexes.length) return indexes;

    const start = referencePlantingMonthIndex(data);
    return Array.from({ length: 5 }, (_, index) => (start + index) % 12);
}

function cycleMonthsLabel(data) {
    if (data?.ciclo_climatico_meses) return data.ciclo_climatico_meses;
    return cycleMonthIndexes(data).map((index) => months[index].label).join(", ");
}

function escapeHtml(value) {
    return String(value ?? "")
        .replaceAll("&", "&amp;")
        .replaceAll("<", "&lt;")
        .replaceAll(">", "&gt;")
        .replaceAll('"', "&quot;")
        .replaceAll("'", "&#039;");
}

function getAiText(value) {
    if (!value) return "";
    if (typeof value === "string") return value;
    if (typeof value === "number") return String(value);
    if (Array.isArray(value)) {
        return value.map(getAiText).find(Boolean) || "";
    }
    if (typeof value !== "object") return "";

    const directText = [
        value.text,
        value.output,
        value.response,
        value.content,
        value.candidates,
        value.parts,
        value.message,
        value.data,
        value.result,
    ].map(getAiText).find(Boolean);

    if (directText) return directText;

    return Object.values(value).map(getAiText).find(Boolean) || "";
}

function getMonthlyValue(values, index, suffix) {
    if (!Array.isArray(values)) return "Sem dado";
    const value = toNumber(values[index], NaN);
    return Number.isFinite(value) ? `${value.toFixed(1)}${suffix}` : "Sem dado";
}

function setText(id, value) {
    const element = document.getElementById(id);
    if (element) element.innerText = value ?? "-";
}

function isWindowWebhookConfigured() {
    return urlN8nJanelas && !urlN8nJanelas.includes("COLE_AQUI");
}

function isRegionalWebhookConfigured() {
    return urlN8nMunicipios && !urlN8nMunicipios.includes("COLE_AQUI");
}

function firstValue(...values) {
    return values.find((value) => value !== null && value !== undefined && value !== "") ?? "-";
}

function windowPeriodLabel(janela) {
    return firstValue(
        janela.periodo,
        janela.periodo_formatado,
        janela.label_periodo,
        janela.inicio && janela.fim ? `${janela.inicio} a ${janela.fim}` : null,
        janela.data_inicio_formatada && janela.data_fim_formatada ? `${janela.data_inicio_formatada} a ${janela.data_fim_formatada}` : null,
        janela.data_inicio && janela.data_fim ? `${janela.data_inicio} a ${janela.data_fim}` : null,
        janela.label
    );
}

function windowSuggestedDate(janela) {
    return firstValue(
        janela.dia_sugerido,
        janela.data_sugerida_formatada,
        janela.dia_sugerido_formatado,
        janela.data_sugerida,
        janela.data_sugerida_iso,
        janela.value
    );
}

function windowSuggestedIso(janela) {
    return firstValue(janela.data_sugerida_iso, janela.value, janela.data_sugerida);
}

function idealMonthLabel(data, best) {
    const ideal = data.mes_ideal;
    if (ideal && typeof ideal === "object") {
        return firstValue(ideal.mes_nome, ideal.mes_curto, ideal.label, ideal.resumo);
    }

    return firstValue(ideal, best.mes_nome, best.mes_curto, best.mes, "-");
}

function windowRiskLabel(janela) {
    const risco = firstValue(janela.risco_zarc, janela.risco, janela.value_risco, null);
    if (risco === "-") return "-";
    return String(risco).includes("%") ? `ZARC ${risco}` : `ZARC ${risco}%`;
}

function windowStatusLabel(janela) {
    return statusLabel(janela.status_final || janela.status_zarc || janela.status || janela.status_recomendacao);
}

function windowColor(janela) {
    return corPorStatus({
        cor_mapa: janela.cor_mapa,
        risco_zarc: janela.risco_zarc ?? janela.risco,
        status_final: janela.status_final || janela.status,
    });
}

function selectedWindowOption() {
    const value = janelaPlantioInput?.value;
    const options = state.lastWindowData?.opcoes_select_janelas || [];
    const janelas = state.lastWindowData?.janelas || [];
    return options.find((option) => String(option.value) === String(value))
        || janelas.find((janela) => String(windowSuggestedIso(janela)) === String(value))
        || state.lastWindowData?.melhor_janela
        || null;
}

function selectedPlantingDate() {
    const selected = selectedWindowOption();
    return selected ? windowSuggestedIso(selected) : "";
}

function buildPayloadJanelas(latlng) {
    return {
        latitude: latlng.lat,
        longitude: latlng.lng,
        safra: safraInput?.value || "2025/2026",
        ano_plantio: Number(anoPlantioInput?.value || 2026),
        grupo_cultivar: grupoCultivarInput?.value || "II",
        solo_ad: soloAdInput?.value || "AD4",
        cod_manejo: Number(codManejoInput?.value || 1),
    };
}

function buildPayloadConsulta(latlng, dataSelecionada) {
    return {
        latitude: latlng.lat,
        longitude: latlng.lng,
        data_plantio: dataSelecionada,
        safra: safraInput?.value || "2025/2026",
        grupo_cultivar: grupoCultivarInput?.value || "II",
        solo_ad: soloAdInput?.value || "AD4",
        cod_manejo: Number(codManejoInput?.value || 1),
        cultura: CULTURA,
    };
}

function buildPayloadMunicipios() {
    // FUTURO: modo simples regional pode consultar a melhor combinação ZARC disponível por município,
    // sem exigir que o usuário selecione grupo cultivar e solo AD.
    return {
        uf: regionalUfInput?.value || "PR",
        safra: regionalSafraInput?.value || safraInput?.value || "2025/2026",
        grupo_cultivar: regionalGrupoCultivarInput?.value || grupoCultivarInput?.value || "II",
        solo_ad: regionalSoloAdInput?.value || soloAdInput?.value || "AD4",
        cod_manejo: Number(regionalCodManejoInput?.value || codManejoInput?.value || 1),
        ano_plantio: Number(regionalAnoPlantioInput?.value || anoPlantioInput?.value || 2026),
        risco_max: Number(regionalRiscoMaxInput?.value || 40),
    };
}

function manejoLabel(value) {
    return String(value || "1") === "1" ? "Sequeiro" : `Manejo ${value}`;
}

function territorialParamsText() {
    return `Consulta realizada com: Safra ${safraInput?.value || "2025/2026"} · Grupo ${grupoCultivarInput?.value || "II"} · Solo ${soloAdInput?.value || "AD4"} · ${manejoLabel(codManejoInput?.value || 1)}`;
}

function regionalParamsText() {
    return `Safra ${regionalSafraInput?.value || "2025/2026"} · Grupo ${regionalGrupoCultivarInput?.value || "II"} · Solo ${regionalSoloAdInput?.value || "AD4"} · ${manejoLabel(regionalCodManejoInput?.value || 1)} · Risco até ${regionalRiscoMaxInput?.value || "40"}%`;
}

function isRegionalDefaultParams() {
    return (regionalSafraInput?.value || "2025/2026") === "2025/2026"
        && (regionalAnoPlantioInput?.value || "2026") === "2026"
        && (regionalGrupoCultivarInput?.value || "II") === "II"
        && (regionalSoloAdInput?.value || "AD4") === "AD4"
        && String(regionalCodManejoInput?.value || "1") === "1"
        && String(regionalRiscoMaxInput?.value || "40") === "40";
}

function updateParameterSummaries() {
    setText("territorialParamSummary", territorialParamsText());
    setText("regionalDefaultParams", `${isRegionalDefaultParams() ? "Parâmetros padrão" : "Parâmetros usados"}: ${regionalParamsText()}`);
    setText("regionalFiltroResumo", regionalParamsText());
}

function regionalRiskColor(risco) {
    return corPorStatus({ risco_zarc: risco });
}

function regionalScoreColor(score) {
    const value = toNumber(score, null);
    if (value === null) return "#7f8c8d";
    if (value >= 85) return "#2ecc71";
    if (value >= 70) return "#4f9f68";
    if (value >= 50) return "#f1c40f";
    return "#e67e22";
}

function regionalPeriodLabel(item) {
    return item.inicio && item.fim ? `${item.inicio} a ${item.fim}` : "-";
}

function regionalRiskLabel(item) {
    if (item.status_label) return item.status_label;
    return item.risco ? `ZARC ${item.risco}%` : "Fora do zoneamento";
}

function regionalScoreLabel(item) {
    return item.score_regional === null || item.score_regional === undefined ? "Sem score" : `${item.score_regional}/100`;
}

function asciiText(value) {
    return String(value ?? "")
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .replace(/[^\x20-\x7E]/g, "");
}

function regionalClimateLabel(value, suffix) {
    return value === null || value === undefined ? "-" : `${value} ${suffix}`;
}

function regionalPopupContent(item, index) {
    const color = regionalRiskColor(item.risco);
    const scoreColor = regionalScoreColor(item.score_regional);
    const alertas = Array.isArray(item.alertas_complementares) && item.alertas_complementares.length
        ? item.alertas_complementares.join(" ")
        : "Sem alertas complementares.";
    const criterio = "No ranking, o risco oficial do ZARC sempre tem prioridade. O score regional é usado apenas como critério de desempate entre municípios com o mesmo nível de risco.";
    const alertasTexto = asciiText(alertas);
    const fonteTexto = asciiText(item.portaria || item.fonte_url || "-");
    return `
        <div class="popup-head" style="background:${color}">
            <h3 class="popup-city">${escapeHtml(firstValue(item.posicao_ranking, index + 1))}. ${escapeHtml(item.nome_municipio || "Município")}</h3>
            <div class="popup-status">
                <span>${escapeHtml(regionalRiskLabel(item))}</span>
                <span>Score ${escapeHtml(regionalScoreLabel(item))}</span>
            </div>
        </div>
        <div class="popup-body">
            <div class="stats-grid">
                <div class="stat-box">
                    <span class="stat-val">${escapeHtml(regionalPeriodLabel(item))}</span>
                    <span class="stat-lbl">Janela ideal</span>
                </div>
                <div class="stat-box">
                    <span class="stat-val">${escapeHtml(item.dia_sugerido || "-")}</span>
                    <span class="stat-lbl">Dia sugerido</span>
                </div>
                <div class="stat-box">
                    <span class="stat-val">${escapeHtml(item.portaria || "-")}</span>
                    <span class="stat-lbl">Portaria</span>
                </div>
            </div>
            <div class="ai-box">
                <strong>Índice de Priorização Regional</strong>
                <span class="score-badge" style="background:${scoreColor}">${escapeHtml(regionalScoreLabel(item))}</span>
                ${escapeHtml(item.classe_score || "Score não aplicável")}
            </div>
            <div class="score-breakdown">
                <span><strong>${escapeHtml(firstValue(item.score_zarc, "-"))}</strong>ZARC oficial</span>
                <span><strong>${escapeHtml(firstValue(item.score_janela_quantidade, "-"))}</strong>Qtd. janelas</span>
                <span><strong>${escapeHtml(firstValue(item.score_janela_continuidade, "-"))}</strong>Continuidade</span>
                <span><strong>${escapeHtml(firstValue(item.score_clima_temperatura, "-"))}</strong>Temperatura</span>
                <span><strong>${escapeHtml(firstValue(item.score_clima_chuva, "-"))}</strong>Chuva</span>
                <span><strong>${escapeHtml(firstValue(item.maior_sequencia_janelas, "-"))}</strong>Maior sequência</span>
            </div>
            <div class="ai-box">
                <strong>Clima complementar do ciclo</strong>
                <b>Ciclo:</b> ${escapeHtml(item.ciclo_climatico_meses || "-")}<br>
                <b>Chuva:</b> ${escapeHtml(regionalClimateLabel(item.chuva_ciclo, "mm"))}<br>
                <b>Temperatura:</b> ${escapeHtml(regionalClimateLabel(item.temp_media_ciclo, "°C"))}<br>
                <b>Altitude:</b> ${escapeHtml(regionalClimateLabel(item.altitude, "m"))}
            </div>
            <div class="ai-box">
                <strong>Critério e fonte</strong>
                ${escapeHtml(criterio)}<br>
                <b>Alertas:</b> ${escapeHtml(alertasTexto)}<br>
                <b>Portaria/fonte:</b> ${escapeHtml(fonteTexto)}
            </div>
        </div>
    `;
}

function drawRegionalMarkers(items) {
    regionalLayer.clearLayers();
    state.regionalMarkers.clear();

    items.forEach((item, index) => {
        const lat = toNumber(item.latitude, NaN);
        const lng = toNumber(item.longitude, NaN);
        if (!Number.isFinite(lat) || !Number.isFinite(lng)) return;

        const marker = L.circleMarker(L.latLng(lat, lng), {
            radius: index < 10 ? 7 : 5,
            color: "#fffef8",
            fillColor: regionalRiskColor(item.risco),
            fillOpacity: 0.92,
            weight: 2,
        }).addTo(regionalLayer);

        marker.bindPopup(regionalPopupContent(item, index), { minWidth: 340, maxWidth: 390 });
        state.regionalMarkers.set(String(item.codigo_ibge || index), marker);
    });
}

function openRegionalMunicipio(index) {
    const item = state.regionalResults[index];
    if (!item) return;

    const lat = toNumber(item.latitude, NaN);
    const lng = toNumber(item.longitude, NaN);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
        showToast("Este município não retornou coordenada para abrir no mapa.");
        return;
    }

    const latlng = L.latLng(lat, lng);
    const marker = state.regionalMarkers.get(String(item.codigo_ibge || index));
    map.setView(latlng, Math.max(map.getZoom(), 9));
    if (marker) {
        marker.openPopup();
    } else {
        L.popup({ minWidth: 340, maxWidth: 390 })
            .setLatLng(latlng)
            .setContent(regionalPopupContent(item, index))
            .openOn(map);
    }
    setMenu(false);
}

function renderRegionalResults(data) {
    const municipios = Array.isArray(data.municipios)
        ? data.municipios
        : (Array.isArray(data.melhores_municipios) ? data.melhores_municipios : []);
    const resumo = data.resumo || {};
    state.regionalResults = municipios;
    const totalRegional = resumo.total_municipios ?? data.total_municipios ?? municipios.length;
    const ufRegional = resumo.uf || data.uf || regionalUfInput?.value || "-";
    const regionalManejo = resumo.nome_manejo || manejoLabel(resumo.cod_manejo || data.cod_manejo || regionalCodManejoInput?.value || 1);

    setText("regionalUfResumo", ufRegional);
    setText("regionalTotal", totalRegional);
    setText("regionalScoreMedio", resumo.score_medio ?? data.score_medio ?? "-");
    setText("regionalRisco20", resumo.total_risco_20 ?? resumo.risco_20 ?? 0);
    setText("regionalRisco30", resumo.total_risco_30 ?? resumo.risco_30 ?? 0);
    setText("regionalRisco40", resumo.total_risco_40 ?? resumo.risco_40 ?? 0);
    setText(
        "regionalFiltroResumo",
        `Safra ${resumo.safra || data.safra || regionalSafraInput?.value || "-"} · Grupo ${resumo.grupo_cultivar || data.grupo_cultivar || regionalGrupoCultivarInput?.value || "-"} · Solo ${resumo.solo_ad || data.solo_ad || regionalSoloAdInput?.value || "-"} · ${regionalManejo} · Risco até ${resumo.risco_max || data.risco_max || regionalRiscoMaxInput?.value || "40"}%`
    );
    setText("regionalMessage", totalRegional === 1
        ? `1 município encontrado no estado ${ufRegional}.`
        : `${totalRegional} municípios encontrados no estado ${ufRegional}.`);

    const placeholder = document.getElementById("regionalPlaceholder");
    const list = document.getElementById("regionalList");
    if (!list) return;

    if (!municipios.length) {
        if (placeholder) {
            placeholder.hidden = false;
            placeholder.innerText = "Nenhum município encontrado para os filtros selecionados.";
        }
        list.innerHTML = "";
        drawRegionalMarkers([]);
        return;
    }

    if (placeholder) placeholder.hidden = true;
    list.innerHTML = municipios.map((item, index) => `
        <div class="regional-row" data-regional-index="${index}" role="button" tabindex="0">
            <span class="regional-rank">${escapeHtml(firstValue(item.posicao_ranking, item.ranking, index + 1))}</span>
            <span>
                <span class="regional-name">${escapeHtml(item.nome_municipio || "-")}</span>
                <span class="regional-score-line">
                    <span class="score-badge" style="background:${regionalScoreColor(item.score_regional)}">${escapeHtml(regionalScoreLabel(item))}</span>
                    <span class="score-class">${escapeHtml(item.classe_score || "Score não aplicável")}</span>
                </span>
                <span class="regional-meta">
                    <span>${escapeHtml(regionalRiskLabel(item))}</span>
                    <span>${escapeHtml(regionalPeriodLabel(item))}</span>
                    <span>Dia sugerido: ${escapeHtml(item.dia_sugerido || "-")}</span>
                    <span>Chuva: ${escapeHtml(regionalClimateLabel(item.chuva_ciclo, "mm"))}</span>
                    <span>Temp.: ${escapeHtml(regionalClimateLabel(item.temp_media_ciclo, "°C"))}</span>
                    <span>${escapeHtml(item.portaria || "Sem portaria")}</span>
                </span>
            </span>
            <button class="map-link-button" type="button" data-regional-index="${index}">Ver mapa</button>
        </div>
    `).join("");

    list.querySelectorAll(".regional-row").forEach((row) => {
        row.addEventListener("click", () => openRegionalMunicipio(Number(row.dataset.regionalIndex)));
        row.addEventListener("keydown", (event) => {
            if (event.key === "Enter" || event.key === " ") {
                event.preventDefault();
                openRegionalMunicipio(Number(row.dataset.regionalIndex));
            }
        });
    });

    list.querySelectorAll(".map-link-button").forEach((button) => {
        button.addEventListener("click", (event) => {
            event.stopPropagation();
            openRegionalMunicipio(Number(button.dataset.regionalIndex));
        });
    });

    drawRegionalMarkers(municipios);
}

function clearRegionalResults(message = "Nenhuma consulta regional realizada.") {
    state.regionalResults = [];
    state.regionalMarkers.clear();
    regionalLayer.clearLayers();
    setText("regionalUfResumo", "PR");
    setText("regionalTotal", 0);
    setText("regionalScoreMedio", "-");
    setText("regionalRisco20", 0);
    setText("regionalRisco30", 0);
    setText("regionalRisco40", 0);
    updateParameterSummaries();
    setText("regionalMessage", "Escolha os filtros e consulte os municípios com melhor janela ZARC.");

    const placeholder = document.getElementById("regionalPlaceholder");
    const list = document.getElementById("regionalList");
    if (placeholder) {
        placeholder.hidden = false;
        placeholder.innerText = message;
    }
    if (list) list.innerHTML = "";
}

function clearOfficialResult(message = "Aguardando uma janela oficial de plantio.") {
    const officialPlaceholder = document.getElementById("officialPlaceholder");
    const officialContent = document.getElementById("officialContent");

    if (officialPlaceholder) {
        officialPlaceholder.hidden = false;
        officialPlaceholder.innerText = message;
    }

    if (officialContent) officialContent.hidden = true;

    setText("status", "Sem status");
    setText("municipio", "Município");
    setText("zarc", "-");
    setText("classeZarc", "-");
    setText("safraResultado", "-");
    setText("plantioResultado", "-");
    setText("decendioResultado", "-");
    setText("grupoResultado", "-");
    setText("soloResultado", "-");
    setText("manejoResultado", "-");
    setText("mensagemZarc", "");
    setText("portariaResultado", "");
    setText("climaCiclo", "-");
    setText("climaChuvaCiclo", "-");
    setText("climaTempCiclo", "-");
    setText("climaAltitude", "-");
    setText("alertasComplementares", "");
    setText("laudo", "Aguardando consulta.");

    if (state.currentChart) {
        state.currentChart.destroy();
        state.currentChart = null;
    }
}

function clearWindowResults(message = "Clique no mapa para buscar as janelas oficiais do ZARC.") {
    state.lastWindowData = null;

    const bestPlaceholder = document.getElementById("bestWindowPlaceholder");
    const bestContent = document.getElementById("bestWindowContent");
    const windowsPlaceholder = document.getElementById("windowsPlaceholder");
    const windowsList = document.getElementById("windowsList");

    if (bestPlaceholder) {
        bestPlaceholder.hidden = false;
        bestPlaceholder.innerText = message;
    }

    if (bestContent) bestContent.hidden = true;

    if (windowsPlaceholder) {
        windowsPlaceholder.hidden = false;
        windowsPlaceholder.innerText = "As janelas oficiais aparecerão após a consulta.";
    }

    if (windowsList) windowsList.innerHTML = "";

    if (janelaPlantioInput) {
        janelaPlantioInput.innerHTML = '<option value="">Consulte uma coordenada no mapa</option>';
    }
}

function renderResultCards(data, laudo) {
    updateParameterSummaries();
    const status = statusFinalLabel(data);
    const uf = data.uf_municipio || data.uf_zarc || "";
    const municipio = `${data.nome_municipio || "-"}${uf ? ` - ${uf}` : ""}`;
    const statusPill = document.getElementById("status");
    const officialPlaceholder = document.getElementById("officialPlaceholder");
    const officialContent = document.getElementById("officialContent");

    if (officialPlaceholder) officialPlaceholder.hidden = true;
    if (officialContent) officialContent.hidden = false;
    if (statusPill) {
        statusPill.innerText = status;
        statusPill.style.background = corPorStatus(data);
    }

    setText("municipio", municipio);
    setText("zarc", formatarZarc(data));
    setText("classeZarc", data.classe_zarc || "-");
    setText("safraResultado", data.safra || "-");
    setText("plantioResultado", data.data_plantio_formatada || data.data_plantio || "-");
    setText("decendioResultado", data.decendio || "-");
    setText("grupoResultado", data.grupo_cultivar || "-");
    setText("soloResultado", data.solo_ad || "-");
    setText("manejoResultado", data.nome_manejo || (String(data.cod_manejo || "1") === "1" ? "Sequeiro" : "-"));
    setText("mensagemZarc", data.uf_tem_zarc_cevada === false
        ? "Esta UF não possui indicação carregada no ZARC para cevada de sequeiro na safra selecionada."
        : (data.risco_zarc === null || data.risco_zarc === undefined
            ? "Fora do zoneamento para a combinação informada."
            : (data.mensagem_zarc || "")));
    setText("portariaResultado", data.portaria ? `Portaria: ${data.portaria}` : "");

    setText("climaCiclo", cycleMonthsLabel(data));
    setText("climaChuvaCiclo", data.chuva_ciclo !== null && data.chuva_ciclo !== undefined ? `${data.chuva_ciclo} mm` : "-");
    setText("climaTempCiclo", firstValue(data.temp_media_ciclo, data.temp_ciclo) !== "-" ? `${firstValue(data.temp_media_ciclo, data.temp_ciclo)} °C` : "-");
    setText("climaAltitude", data.altitude !== null && data.altitude !== undefined ? `${data.altitude} m` : "-");
    setText("alertasComplementares", data.resumo_alertas || getAiText(data.alertas_complementares) || "");
    setText("laudo", laudo);
}

function populateWindowSelect(data) {
    if (!janelaPlantioInput) return;

    janelaPlantioInput.innerHTML = "";
    const options = Array.isArray(data.opcoes_select_janelas) ? data.opcoes_select_janelas : [];

    if (!options.length) {
        const option = document.createElement("option");
        option.value = "";
        option.textContent = "Sem janelas oficiais para a combinação";
        janelaPlantioInput.appendChild(option);
        return;
    }

    options.forEach((item) => {
        const option = document.createElement("option");
        option.value = item.value;
        option.textContent = item.label || item.value;
        janelaPlantioInput.appendChild(option);
    });

    const suggested = data.melhor_janela?.data_sugerida_iso || data.melhor_janela?.value || options[0]?.value;
    if (suggested) {
        janelaPlantioInput.value = suggested;
    }
}

function renderWindowCards(data) {
    updateParameterSummaries();
    state.lastWindowData = data;
    populateWindowSelect(data);

    const bestPlaceholder = document.getElementById("bestWindowPlaceholder");
    const bestContent = document.getElementById("bestWindowContent");
    const windowsPlaceholder = document.getElementById("windowsPlaceholder");
    const windowsList = document.getElementById("windowsList");
    const best = data.melhor_janela || {};
    const uf = data.uf_municipio || data.uf_zarc || "";

    if (data.status_recomendacao !== "COM_JANELAS_ZARC") {
        const message = data.status_recomendacao === "UF_SEM_ZARC_CEVADA"
            ? "Esta UF não possui indicação carregada no ZARC para cevada de sequeiro na safra selecionada."
            : data.status_recomendacao === "MUNICIPIO_NAO_IDENTIFICADO"
                ? "Município não identificado ou sem dados disponíveis para a coordenada selecionada."
                : "Não há janela oficial de plantio no ZARC para a combinação informada.";

        if (bestPlaceholder) {
            bestPlaceholder.hidden = false;
            bestPlaceholder.innerText = message;
        }
        if (bestContent) bestContent.hidden = true;
        if (windowsPlaceholder) {
            windowsPlaceholder.hidden = false;
            windowsPlaceholder.innerText = "Sem janelas oficiais para a combinação.";
        }
        if (windowsList) windowsList.innerHTML = "";
        clearOfficialResult(message);
        return;
    }

    if (bestPlaceholder) bestPlaceholder.hidden = true;
    if (bestContent) bestContent.hidden = false;
    if (windowsPlaceholder) windowsPlaceholder.hidden = true;

    setText("janelaMunicipio", `${data.nome_municipio || "-"}${uf ? ` - ${uf}` : ""}`);
    setText("melhorJanelaPeriodo", windowPeriodLabel(best));
    setText("melhorJanelaDia", windowSuggestedDate(best));
    setText("melhorJanelaMes", idealMonthLabel(data, best));
    setText("melhorJanelaRisco", windowRiskLabel(best));
    setText("melhorJanelaClasse", firstValue(best.classe_zarc, best.classe, data.classe_zarc, "-"));
    setText("melhorJanelaCriterio", data.criterio_recomendacao || "Menor risco disponível no ZARC oficial para esta combinação.");
    setText("melhorJanelaMensagem", data.mensagem || "");

    if (!windowsList) return;
    const janelas = Array.isArray(data.janelas) ? data.janelas : [];
    windowsList.innerHTML = janelas.length ? janelas.map((janela) => `
        <div class="window-row">
            <span>
                <strong>${escapeHtml(windowPeriodLabel(janela))}</strong>
                <span class="window-details">
                    <span>Dia sugerido: ${escapeHtml(windowSuggestedDate(janela))}</span>
                    <span>Status: ${escapeHtml(windowStatusLabel(janela))}</span>
                </span>
                ${janela.portaria ? `<br>Portaria: ${escapeHtml(janela.portaria)}` : ""}
            </span>
            <span class="window-risk" style="background:${windowColor(janela)}">${escapeHtml(windowRiskLabel(janela))}</span>
        </div>
    `).join("") : '<div class="result-placeholder">Sem janelas oficiais para a combinação.</div>';
}

function buildPayload(latlng) {
    return buildPayloadConsulta(latlng, selectedPlantingDate() || "2026-06-15");
}

function popupContent(data) {
    const color = corPorStatus(data);
    const city = escapeHtml(data.nome_municipio || "Área analisada");
    const statusFinal = statusFinalLabel(data);
    const zarcTexto = formatarZarc(data);
    const uf = data.uf_municipio || data.uf_zarc || "";
    const laudo = getLaudo(data);
    const laudoResumo = laudo.length > 420 ? `${laudo.slice(0, 420)}...` : laudo;

    return `
        <div class="popup-head" style="background:${color}">
            <h3 class="popup-city">${city}${uf ? ` - ${escapeHtml(uf)}` : ""}</h3>
            <div class="popup-status">
                <span>Cevada · ${escapeHtml(statusFinal)}</span>
                <span>${escapeHtml(zarcTexto)}</span>
            </div>
        </div>
        <div class="popup-body">
            <div class="ai-box">
                <strong>Resultado oficial ZARC</strong>
                <b>Resultado:</b> ${escapeHtml(statusFinal)}<br>
                <b>ZARC:</b> ${escapeHtml(zarcTexto)}<br>
                <b>Classe ZARC:</b> ${escapeHtml(data.classe_zarc || "-")}<br>
                <b>Data de semeadura:</b> ${escapeHtml(data.data_plantio_formatada || "-")}<br>
                <b>Grupo:</b> ${escapeHtml(data.grupo_cultivar || "-")}<br>
                <b>Solo:</b> ${escapeHtml(data.solo_ad || "-")}<br>
                <b>Manejo:</b> ${escapeHtml(data.nome_manejo || "Sequeiro")}
            </div>

            <div class="ai-box">
                <strong>Laudo técnico</strong>
                ${escapeHtml(laudoResumo)}
            </div>
        </div>
    `;
}

function renderChart(data) {
    window.setTimeout(() => {
        const canvas = document.getElementById("resultChart");
        if (!canvas) return;
        const ctx = canvas.getContext("2d");
        if (state.currentChart) state.currentChart.destroy();

        const cycleIndexes = cycleMonthIndexes(data);
        const rainColors = months.map((_, index) => cycleIndexes.includes(index) ? "#2f6f3e" : "rgba(213, 163, 53, 0.34)");

        state.currentChart = new Chart(ctx, {
            type: "bar",
            data: {
                labels: months.map((month) => month.label),
                datasets: [
                    {
                        label: "Chuva (mm)",
                        data: Array.isArray(data.grafico_chuva) ? data.grafico_chuva : [],
                        backgroundColor: rainColors,
                        borderColor: rainColors.map((color) => color === "#2f6f3e" ? "#12351f" : "#d5a335"),
                        borderWidth: 1,
                        yAxisID: "y",
                    },
                    {
                        label: "Temperatura (°C)",
                        data: Array.isArray(data.grafico_temp) ? data.grafico_temp : [],
                        type: "line",
                        borderColor: "#8f4c2d",
                        backgroundColor: "#8f4c2d",
                        borderWidth: 2,
                        pointRadius: months.map((_, index) => cycleIndexes.includes(index) ? 4 : 2),
                        tension: 0.35,
                        yAxisID: "y1",
                    },
                ],
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                plugins: {
                    legend: {
                        display: true,
                        labels: { boxWidth: 10, color: "#314134", font: { size: 11 } },
                    },
                },
                scales: {
                    x: { grid: { display: false }, ticks: { color: "#697462", font: { size: 10 } } },
                    y: { position: "left", grid: { color: "#e5eadf" }, ticks: { color: "#697462", font: { size: 10 } } },
                    y1: { position: "right", grid: { display: false }, ticks: { color: "#697462", font: { size: 10 } } },
                },
            },
        });
    }, 40);
}

function drawAnalysis(analysis) {
    const color = corPorStatus(analysis.data);
    const radius = 22000;

    if (analysis.zone) zonesLayer.removeLayer(analysis.zone);
    if (analysis.marker) markerLayer.removeLayer(analysis.marker);

    analysis.zone = L.circle(analysis.latlng, {
        radius,
        color,
        fillColor: color,
        fillOpacity: 0.3,
        opacity: 0.82,
        weight: 2,
    }).addTo(zonesLayer);

    analysis.marker = L.circleMarker(analysis.latlng, {
        radius: 7,
        color: "#fffef8",
        fillColor: color,
        fillOpacity: 1,
        weight: 2,
    }).addTo(markerLayer);

    analysis.zone.on("click", () => openAnalysis(analysis));
    analysis.marker.on("click", () => openAnalysis(analysis));
}

function renderSummary() {
    const total = state.analyses.length;
    const high = state.analyses.filter((analysis) => {
        const rawStatus = normalizeStatus(analysis.data.status_final || analysis.data.status_aptidao);
        const labelStatus = normalizeStatus(statusFinalLabel(analysis.data));
        const status = `${rawStatus} ${labelStatus}`;
        const positive = status.includes("VIAVEL") || status.includes("VIÁVEL") || status.includes("APTA") || status.includes("APTO");
        const negative = status.includes("INAP") || status.includes("NAO") || status.includes("NÃO") || status.includes("FORA") || status.includes("NAO_RECOMENDADO");
        return positive && !negative;
    }).length;
    const withReport = state.analyses.filter((analysis) => getLaudo(analysis.data) !== "Sem justificativa retornada pelo servidor.").length;

    document.getElementById("totalAnalyses").textContent = total;
    document.getElementById("aptAnalyses").textContent = high;
    document.getElementById("averageScore").textContent = withReport;
}

function renderHistory() {
    renderSummary();

    if (!state.analyses.length) {
        historyList.innerHTML = '<div class="history-empty">Nenhuma análise registrada.</div>';
        return;
    }

    historyList.innerHTML = "";
    state.analyses.slice().reverse().forEach((analysis) => {
        const color = corPorStatus(analysis.data);
        const statusFinal = statusFinalLabel(analysis.data);
        const zarcTexto = formatarZarc(analysis.data);
        const button = document.createElement("button");
        button.className = "history-item";
        button.type = "button";
        button.innerHTML = `
            <span class="dot" style="background:${color}"></span>
            <span>
                <span class="history-name">${escapeHtml(analysis.data.nome_municipio || "Área analisada")}</span>
                <span class="history-meta">${escapeHtml(statusFinal)} · ${escapeHtml(zarcTexto)} · ciclo: ${escapeHtml(cycleMonthsLabel(analysis.data))}</span>
            </span>
            <span class="score-pill" style="background:${color}">${escapeHtml(analysis.data.classe_zarc || statusFinal)}</span>
        `;
        button.addEventListener("click", () => {
            map.setView(analysis.latlng, Math.max(map.getZoom(), 9));
            openAnalysis(analysis);
            setMenu(false);
        });
        historyList.appendChild(button);
    });
}

function refreshAnalyses() {
    state.analyses.forEach(drawAnalysis);
    renderHistory();

    if (state.activePopup) {
        renderResultCards(state.activePopup.data, getLaudo(state.activePopup.data));
        state.activePopup.setContent(popupContent(state.activePopup.data));
        renderChart(state.activePopup.data);
    }
}

function openAnalysis(analysis) {
    state.activePopup = analysis;
    renderResultCards(analysis.data, getLaudo(analysis.data));
    L.popup({ minWidth: 360, maxWidth: 390 })
        .setLatLng(analysis.latlng)
        .setContent(popupContent(analysis.data))
        .openOn(map);
    renderChart(analysis.data);
}

async function fetchJson(url, payload, errorMessage) {
    const response = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
    });

    if (!response.ok) {
        throw new Error(`${errorMessage} (${response.status})`);
    }

    const resposta = await response.json();
    return normalizarRespostaN8n(resposta);
}

async function consultarJanelas(latlng) {
    if (!isWindowWebhookConfigured()) {
        throw new Error("Configure a constante urlN8nJanelas com a URL do webhook de janelas ZARC.");
    }

    return fetchJson(
        urlN8nJanelas,
        buildPayloadJanelas(latlng),
        "Não foi possível consultar as janelas oficiais de plantio"
    );
}

async function consultarMunicipiosZarc() {
    if (!isRegionalWebhookConfigured()) {
        throw new Error("Configure a constante urlN8nMunicipios com a URL do webhook de municípios ZARC.");
    }

    return fetchJson(
        urlN8nMunicipios,
        buildPayloadMunicipios(),
        "Não foi possível consultar os municípios aptos"
    );
}

async function consultarResultadoJanela(latlng, dataSelecionada, popup) {
    const data = normalizeClimateData(await fetchJson(
        urlN8n,
        buildPayloadConsulta(latlng, dataSelecionada),
        "Não foi possível consultar o resultado ZARC para a janela selecionada"
    ));

    const laudo = data ? getLaudo(data) : "Sem justificativa retornada pelo servidor.";

    console.log("Resposta normalizada:", data);
    console.log("Laudo usado:", laudo);

    if (!data) {
        popup?.setContent('<div class="loader">Município não identificado ou sem dados disponíveis para a coordenada selecionada.</div>');
        showToast("Município não identificado ou sem dados disponíveis para a coordenada selecionada.");
        return null;
    }

    renderResultCards(data, laudo);

    if (!hasMonthlyClimate(data)) {
        showToast("Laudo recebido, mas sem séries climáticas para o gráfico.");
    }

    const analysis = {
        id: window.crypto && window.crypto.randomUUID ? window.crypto.randomUUID() : String(Date.now() + Math.random()),
        latlng,
        data,
        createdAt: new Date(),
    };

    state.analyses.push(analysis);
    drawAnalysis(analysis);
    renderHistory();
    state.activePopup = analysis;
    popup?.setContent(popupContent(data));
    renderChart(data);
    return analysis;
}

async function analyzePoint(latlng, options = {}) {
    if (!brazilBounds.pad(0.02).contains(latlng)) {
        showToast("Selecione uma coordenada dentro do Brasil.");
        return;
    }

    const popup = L.popup({ minWidth: 300 })
        .setLatLng(latlng)
        .setContent('<div class="loader">Analisando cevada...</div>')
        .openOn(map);

    try {
        state.selectedLatLng = latlng;
        popup.setContent('<div class="loader">Consultando janelas oficiais do ZARC...</div>');

        const janelasData = await consultarJanelas(latlng);
        console.log("Resposta janelas ZARC:", janelasData);
        renderWindowCards(janelasData);
        setSlide(0);
        setMenu(true);

        if (janelasData.status_recomendacao !== "COM_JANELAS_ZARC") {
            const message = janelasData.status_recomendacao === "UF_SEM_ZARC_CEVADA"
                ? "Esta UF não possui indicação carregada no ZARC para cevada de sequeiro na safra selecionada."
                : janelasData.status_recomendacao === "MUNICIPIO_NAO_IDENTIFICADO"
                    ? "Município não identificado ou sem dados disponíveis para a coordenada selecionada."
                    : "Não há janela oficial de plantio no ZARC para a combinação informada.";
            popup.setContent(`<div class="loader">${escapeHtml(message)}</div>`);
            showToast(message);
            return;
        }

        const dataSelecionada = selectedPlantingDate();
        if (!dataSelecionada) {
            popup.setContent('<div class="loader">Não há janela oficial de plantio no ZARC para a combinação informada.</div>');
            showToast("Não há janela oficial de plantio no ZARC para a combinação informada.");
            return;
        }

        popup.setContent('<div class="loader">Consultando resultado ZARC da janela selecionada...</div>');
        const analysis = await consultarResultadoJanela(latlng, dataSelecionada, popup);
        if (analysis && options.cityName && !analysis.data.nome_municipio) {
            analysis.data.nome_municipio = options.cityName;
            renderResultCards(analysis.data, getLaudo(analysis.data));
            popup.setContent(popupContent(analysis.data));
        }
    } catch (err) {
        console.error(err);
        const message = err.message.includes("janelas")
            ? "Não foi possível consultar as janelas oficiais de plantio. Verifique a conexão ou tente novamente."
            : "Não foi possível consultar o resultado ZARC para a janela selecionada.";
        popup.setContent(`<div class="loader">${escapeHtml(message)}</div>`);
        showToast(message);
    }
}

async function searchCity(query) {
    const params = new URLSearchParams({
        q: query,
        format: "json",
        limit: "1",
        countrycodes: "br",
        addressdetails: "1",
    });

    const response = await fetch(`https://nominatim.openstreetmap.org/search?${params.toString()}`, {
        headers: { "Accept-Language": "pt-BR" },
    });

    if (!response.ok) throw new Error(`Geocodificação retornou ${response.status}`);

    const results = await response.json();
    if (!results.length) return null;

    return {
        name: results[0].display_name,
        latlng: L.latLng(Number(results[0].lat), Number(results[0].lon)),
    };
}

function exportCsv() {
    if (!state.analyses.length) {
        showToast("Nenhuma análise para exportar.");
        return;
    }

    const header = ["cidade", "data_plantio", "status_zarc", "risco_zarc", "ciclo_climatico", "latitude", "longitude"];
    const rows = state.analyses.map((analysis) => {
        return [
            analysis.data.nome_municipio || "Área analisada",
            analysis.data.data_plantio_formatada || analysis.data.data_plantio || "",
            statusFinalLabel(analysis.data),
            formatarZarc(analysis.data),
            cycleMonthsLabel(analysis.data),
            analysis.latlng.lat.toFixed(6),
            analysis.latlng.lng.toFixed(6),
        ];
    });

    const csv = [header, ...rows]
        .map((row) => row.map((cell) => `"${String(cell).replaceAll('"', '""')}"`).join(","))
        .join("\n");

    const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "zoneamento-cevada-zarc.csv";
    link.click();
    URL.revokeObjectURL(url);
}

map.on("click", (event) => analyzePoint(event.latlng));

searchForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    const query = citySearch.value.trim();
    if (!query) return;

    searchButton.disabled = true;
    searchButton.textContent = "Buscando";

    try {
        const result = await searchCity(query);
        if (!result) {
            showToast("Cidade não encontrada. Tente incluir a UF.");
            return;
        }

        map.setView(result.latlng, 10);
        setMenu(false);
        await analyzePoint(result.latlng, { cityName: result.name });
    } catch (err) {
        console.error(err);
        showToast("Não foi possível buscar a cidade agora.");
    } finally {
        searchButton.disabled = false;
        searchButton.textContent = "Buscar";
    }
});

regionalForm?.addEventListener("submit", async (event) => {
    event.preventDefault();
    updateParameterSummaries();

    if (regionalSubmit) {
        regionalSubmit.disabled = true;
        regionalSubmit.textContent = "Consultando";
    }

    setText("regionalMessage", "Consultando municípios aptos no ZARC...");

    try {
        const data = await consultarMunicipiosZarc();
        renderRegionalResults(data);
        setSlide(1);
        setMenu(true);

        if (state.regionalResults.length) {
            showToast(state.regionalResults.length === 1
                ? "1 município encontrado na consulta regional."
                : `${state.regionalResults.length} municípios encontrados na consulta regional.`);
        } else {
            showToast("Nenhum município encontrado para estes filtros.");
        }
    } catch (err) {
        console.error(err);
        setText("regionalMessage", "Não foi possível consultar os municípios aptos. Verifique se o workflow municipios-zarc está ativo.");
        showToast("Não foi possível consultar a lista regional agora.");
    } finally {
        if (regionalSubmit) {
            regionalSubmit.disabled = false;
            regionalSubmit.textContent = "Listar municípios aptos";
        }
    }
});

locateButton.addEventListener("click", () => {
    if (!navigator.geolocation) {
        showToast("Seu navegador não liberou geolocalização.");
        return;
    }

    locateButton.disabled = true;
    navigator.geolocation.getCurrentPosition(
        (position) => {
            const latlng = L.latLng(position.coords.latitude, position.coords.longitude);
            map.setView(latlng, 10);
            setMenu(false);
            analyzePoint(latlng);
            locateButton.disabled = false;
        },
        () => {
            showToast("Não foi possível obter sua localização.");
            locateButton.disabled = false;
        },
        { enableHighAccuracy: true, timeout: 10000 }
    );
});

clearButton.addEventListener("click", () => {
    state.analyses = [];
    state.activePopup = null;
    state.selectedLatLng = null;
    state.regionalResults = [];
    zonesLayer.clearLayers();
    markerLayer.clearLayers();
    regionalLayer.clearLayers();
    state.regionalMarkers.clear();
    map.closePopup();
    clearWindowResults();
    clearOfficialResult("Clique no mapa ou busque uma cidade para consultar o zoneamento oficial.");
    clearRegionalResults();
    renderHistory();
    showToast("Análises removidas do mapa.");
});

fitButton.addEventListener("click", () => {
    const layers = [...zonesLayer.getLayers(), ...markerLayer.getLayers(), ...regionalLayer.getLayers()];
    if (!layers.length) {
        showToast("Ainda não há zonas analisadas para enquadrar.");
        return;
    }

    const group = L.featureGroup(layers);
    map.fitBounds(group.getBounds().pad(0.22));
    setMenu(false);
});

exportButton.addEventListener("click", exportCsv);
janelaPlantioInput?.addEventListener("change", async () => {
    if (!state.selectedLatLng || !janelaPlantioInput.value) return;

    const popup = L.popup({ minWidth: 300 })
        .setLatLng(state.selectedLatLng)
        .setContent('<div class="loader">Atualizando resultado da janela selecionada...</div>')
        .openOn(map);

    try {
        await consultarResultadoJanela(state.selectedLatLng, selectedPlantingDate(), popup);
    } catch (err) {
        console.error(err);
        const message = "Não foi possível consultar o resultado ZARC para a janela selecionada.";
        popup.setContent(`<div class="loader">${escapeHtml(message)}</div>`);
        showToast(message);
    }
});

[safraInput, anoPlantioInput, grupoCultivarInput, soloAdInput, codManejoInput].forEach((input) => {
    input?.addEventListener("change", () => {
        updateParameterSummaries();
        clearWindowResults("Consulte novamente a coordenada para buscar as janelas oficiais desta combinação.");
        clearOfficialResult("Consulte novamente a coordenada para atualizar o resultado ZARC desta combinação.");
    });
});

[
    regionalUfInput,
    regionalSafraInput,
    regionalAnoPlantioInput,
    regionalGrupoCultivarInput,
    regionalSoloAdInput,
    regionalCodManejoInput,
    regionalRiscoMaxInput,
].forEach((input) => {
    input?.addEventListener("change", updateParameterSummaries);
});

updateParameterSummaries();
renderHistory();

