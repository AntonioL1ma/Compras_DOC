/* ==========================================================================
   Módulo de Compras - Guia do usuário
   ========================================================================== */
(function () {
    'use strict';

    const $  = (s, el = document) => el.querySelector(s);
    const $$ = (s, el = document) => Array.from(el.querySelectorAll(s));

    const armazenamento = {
        get(tipo, chave) { try { return window[tipo].getItem(chave); } catch (e) { return null; } },
        set(tipo, chave, valor) { try { window[tipo].setItem(chave, valor); } catch (e) { /* sem storage */ } }
    };

    const escapar = s => String(s).replace(/[&<>"']/g,
        c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

    // ── Toast ────────────────────────────────────────────────────────────
    let toastTimer;
    function toast(msg) {
        const t = $('#toast');
        if (!t) return;
        t.textContent = msg;
        t.classList.add('visivel');
        clearTimeout(toastTimer);
        toastTimer = setTimeout(() => t.classList.remove('visivel'), 1600);
    }

    // ── Tema ─────────────────────────────────────────────────────────────
    const temaSalvo = armazenamento.get('localStorage', 'compras-tema');
    if (temaSalvo) document.documentElement.dataset.theme = temaSalvo;

    $('#temaBtn').addEventListener('click', () => {
        const escuroAtual = document.documentElement.dataset.theme
            ? document.documentElement.dataset.theme === 'dark'
            : matchMedia('(prefers-color-scheme: dark)').matches;
        const novo = escuroAtual ? 'light' : 'dark';
        document.documentElement.dataset.theme = novo;
        armazenamento.set('localStorage', 'compras-tema', novo);
    });

    // ── Menu (mobile + link ativo) ───────────────────────────────────────
    const menu = $('#menu');
    $('#menuBtn').addEventListener('click', () => menu.classList.toggle('aberto'));
    $$('a', menu).forEach(a => a.addEventListener('click', () => menu.classList.remove('aberto')));

    const links = new Map($$('a[href^="#"]', menu).map(a => [a.getAttribute('href').slice(1), a]));
    if ('IntersectionObserver' in window) {
        const obs = new IntersectionObserver(entradas => {
            entradas.forEach(e => {
                if (!e.isIntersecting) return;
                links.forEach(a => a.classList.remove('ativo'));
                const link = links.get(e.target.id);
                if (link) link.classList.add('ativo');
            });
        }, { rootMargin: '-30% 0px -60% 0px' });
        $$('main section[id]').forEach(s => obs.observe(s));
    }

    /* ======================================================================
       SIMULADOR DE FAIXA DE APROVAÇÃO

       Reproduz a regra do sistema: entre as faixas que cobrem o valor, UMA
       responde pelo pedido. O servidor resolve isso com SELECT TOP 1 e este
       mesmo critério de ordenação:
         1) faixa de departamento antes da faixa geral
         2) maior nível
         3) maior valor mínimo
       As faixas abaixo são exemplos; as reais vêm do cadastro da unidade.
       ====================================================================== */
    const FAIXAS = [
        { nome: 'Compra operacional', nivel: 1, min: 0,        max: 500,   quem: 'Coordenação da unidade', depto: null },
        { nome: 'Compra média',       nivel: 2, min: 500.01,   max: 5000,  quem: 'Gerência da unidade',    depto: null },
        { nome: 'Compra alta',        nivel: 3, min: 5000.01,  max: 20000, quem: 'Direção regional',       depto: null },
        { nome: 'Investimento',       nivel: 4, min: 20000.01, max: null,  quem: 'Diretoria',              depto: null },
        { nome: 'Obras e reparos',    nivel: 5, min: 1000.01,  max: null,  quem: 'Engenharia',             depto: 'manutencao' },
        { nome: 'Verba de campanha',  nivel: 5, min: 2000.01,  max: null,  quem: 'Marketing corporativo',  depto: 'marketing' }
    ];

    const ATALHOS = [180, 1200, 8500, 45000];

    const $valor     = $('#simValor');
    const $depto     = $('#simDepto');
    const $chips     = $('#simChips');
    const $resultado = $('#simResultado');
    const $nota      = $('#simNota');

    const fmt = n => 'R$ ' + n.toLocaleString('pt-BR',
        { minimumFractionDigits: 2, maximumFractionDigits: 2 });

    /* Lê o valor no padrão brasileiro: ponto é separador de milhar e vírgula
       é decimal. Aceita o campo com ou sem máscara. */
    function lerValor(txt) {
        let limpo = String(txt).replace(/[^\d,.-]/g, '');
        if (limpo === '') return 0;
        limpo = limpo.replace(/\./g, '').replace(',', '.');
        const n = parseFloat(limpo);
        return (isNaN(n) || n < 0) ? 0 : n;
    }

    /* Faixas que cobrem o valor, já na ordem de prioridade do servidor.
       Sem departamento, só as faixas gerais concorrem. */
    function candidatas(valor, depto) {
        return FAIXAS.filter(f => {
            if (valor < f.min) return false;
            if (f.max !== null && valor > f.max) return false;
            return depto ? (f.depto === null || f.depto === depto)
                         : (f.depto === null);
        }).sort((a, b) => {
            const ea = a.depto === null ? 1 : 0;
            const eb = b.depto === null ? 1 : 0;
            if (ea !== eb) return ea - eb;
            if (a.nivel !== b.nivel) return b.nivel - a.nivel;
            return b.min - a.min;
        });
    }

    function caixa(classe, icone, titulo, detalhe, extra) {
        return '<div class="sim-resultado ' + classe + '">'
             + '<div class="sim-icone">' + icone + '</div>'
             + '<div class="sim-texto">'
             + '<div class="sim-faixa">' + titulo + '</div>'
             + '<div class="sim-quem">' + detalhe + '</div>'
             + (extra ? '<div class="sim-outras">' + extra + '</div>' : '')
             + '</div></div>';
    }

    function simular() {
        const valor = lerValor($valor.value);
        const depto = $depto.value || null;

        $$('button', $chips).forEach(b => {
            b.classList.toggle('ativo', lerValor(b.dataset.v) === valor);
        });

        if (valor <= 0) {
            $resultado.innerHTML = caixa('neutro', '?', 'Informe um valor',
                'O pedido precisa de um total maior que zero para ser enviado.');
            $nota.textContent = '';
            return;
        }

        const lista = candidatas(valor, depto);

        if (lista.length === 0) {
            $resultado.innerHTML = caixa('falha', '!',
                'Nenhuma faixa cobre este valor',
                'O sistema bloqueia o envio com este aviso. Quem administra o '
                + 'módulo precisa cadastrar a faixa que falta.');
            $nota.textContent = '';
            return;
        }

        const dona   = lista[0];
        const outras = lista.slice(1);

        const escopo = dona.depto === null
            ? 'faixa geral da unidade'
            : 'faixa do departamento';

        const extra = outras.length
            ? 'Também cobrem este valor, mas não decidem: '
              + outras.map(f => escapar(f.nome) + ' (nível ' + f.nivel + ')').join(', ') + '.'
            : '';

        $resultado.innerHTML = caixa('', '&#10003;',
            escapar(dona.nome) + ' <span class="tag">nível ' + dona.nivel + '</span>',
            'Decide: <strong>' + escapar(dona.quem) + '</strong> &middot; ' + escopo,
            extra);

        $nota.innerHTML = 'Um pedido de <strong>' + escapar(fmt(valor))
            + '</strong> precisa de <strong>uma aprovação</strong>, da faixa acima. '
            + 'Aprovou, está aprovado; reprovou, volta para o solicitante.';
    }

    if ($valor) {
        ATALHOS.forEach(v => {
            const b = document.createElement('button');
            b.type = 'button';
            b.className = 'chip';
            b.textContent = fmt(v);
            b.dataset.v = String(v);
            b.addEventListener('click', () => { $valor.value = fmt(v); simular(); });
            $chips.appendChild(b);
        });

        $valor.addEventListener('input', simular);
        $depto.addEventListener('change', simular);

        // Ao sair do campo, mostra o número já formatado, para a pessoa ver
        // que o sistema entendeu o valor que ela digitou.
        $valor.addEventListener('blur', () => {
            const v = lerValor($valor.value);
            if (v > 0) $valor.value = fmt(v);
        });

        simular();
    }

    /* ======================================================================
       BUSCA NO GUIA
       Esconde as seções que não contêm o termo e destaca onde ele aparece.
       ====================================================================== */
    const $busca   = $('#busca');
    const $semRes  = $('#semResultado');
    const secoes   = $$('main section[id]');

    /* A seção do simulador tem campos e eventos: redesenhar o HTML dela
       mataria os listeners e zeraria o que a pessoa digitou. Ela entra na
       busca (aparece/some), mas nunca é reconstruída nem destacada. */
    const SEM_DESTAQUE = ['faixas'];
    const redesenhaveis = secoes.filter(s => SEM_DESTAQUE.indexOf(s.id) === -1);

    // Guarda o HTML original de cada seção, para desfazer o destaque.
    const originais = new Map(redesenhaveis.map(s => [s, s.innerHTML]));

    const semAcento = s => String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

    /* Destaca o termo apenas nos nós de texto, para não quebrar as tags
       nem destacar pedaços de atributo (class, href). */
    function destacar(el, termo) {
        const alvo = semAcento(termo);
        const anda = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
        const nos = [];
        let n;
        while ((n = anda.nextNode())) {
            if (n.nodeValue.trim() !== '') nos.push(n);
        }
        nos.forEach(no => {
            const texto = no.nodeValue;
            const plano = semAcento(texto);
            let i = plano.indexOf(alvo);
            if (i === -1) return;

            const frag = document.createDocumentFragment();
            let pos = 0;
            while (i !== -1) {
                if (i > pos) frag.appendChild(document.createTextNode(texto.slice(pos, i)));
                const m = document.createElement('mark');
                m.textContent = texto.slice(i, i + termo.length);
                frag.appendChild(m);
                pos = i + termo.length;
                i = plano.indexOf(alvo, pos);
            }
            if (pos < texto.length) frag.appendChild(document.createTextNode(texto.slice(pos)));
            no.parentNode.replaceChild(frag, no);
        });
    }

    function filtrar() {
        const termo = $busca.value.trim();

        // Restaura o conteúdo original antes de qualquer coisa.
        redesenhaveis.forEach(s => { s.innerHTML = originais.get(s); });
        secoes.forEach(s => s.classList.remove('oculta'));

        if (termo.length < 2) {
            $semRes.style.display = 'none';
            return;
        }

        const alvo = semAcento(termo);
        let achou = 0;

        secoes.forEach(s => {
            if (semAcento(s.textContent).indexOf(alvo) === -1) {
                s.classList.add('oculta');
                return;
            }
            achou++;
            // O simulador continua funcional: aparece, mas não é redesenhado.
            if (SEM_DESTAQUE.indexOf(s.id) === -1) destacar(s, termo);
        });

        $semRes.style.display = achou ? 'none' : 'block';
    }

    if ($busca) {
        $busca.addEventListener('input', filtrar);
        $busca.addEventListener('keydown', e => {
            if (e.key === 'Escape') { $busca.value = ''; filtrar(); }
        });
    }

    // ── Copiar (mantido para blocos que precisem) ────────────────────────
    document.addEventListener('click', async e => {
        const b = e.target.closest('[data-copiar]');
        if (!b) return;
        const alvo = $(b.dataset.copiar);
        const texto = alvo ? alvo.textContent : '';
        try {
            await navigator.clipboard.writeText(texto);
        } catch (err) {
            const ta = document.createElement('textarea');
            ta.value = texto;
            document.body.appendChild(ta);
            ta.select();
            document.execCommand('copy');
            ta.remove();
        }
        toast('Copiado!');
    });

})();
