import React, { useRef } from "react";
import { ArrowRight } from "lucide-react";
import { MODULOS } from "../config";

const SECCOES: { id: string; titulo: string; corpo: React.ReactNode }[] = [
    {
        id: "definicao",
        titulo: "Definição",
        corpo: (
            <>
                <h3 className="font-semibold text-black mb-4">O que é o TECH-GEST: SETIC-FP?</h3>
                <p>
                    É uma aplicação webGIS personalizada para acesso aos produtos e serviços de imagens de satélite, relatórios, mapas, etc. que utiliza
                    inteligência artificial em imagens de satélite para apoiar e monitorar as actividades de Monitoramento do projecto para identificar
                    as principais alterações do uso e ocupação do solo como movimento de terra, construção de infra-estruturas, remoção de vegetação.
                </p>
                <p className="mt-6">
                    O TECH-GEST:SETIC-FP vai permitir a actualização de mapas para planificação e exploração inicial; apoio ao planeamento e
                    localização de minerais; monitoramento e suporte às actividades de monitoramento das obras de construção; aumento da eficiência e
                    redução de custos e melhoria da segurança e sustentabilidade.
                </p>
                <h3 className="font-semibold text-black mt-14 mb-4">Qual a composição TECH-GEST: SETIC-FP?</h3>
                <p>A aplicação tem os seguintes menus disponíveis, com diferentes funcionalidades:</p>
                <ol className="list-decimal pl-6 mt-4 space-y-1 marker:text-stone-400">
                    <li>Projectos (Visão Geral);</li>
                    <li>Análise de Mudanças;</li>
                    <li>Localização e Perímetro;</li>
                    <li>Alertas — Detecção por Satélite;</li>
                    {MODULOS.repositorio && <li>Repositório de imagens;</li>}
                    <li>Cadastro de Projectos;</li>
                    <li>Guia do Utilizador;</li>
                    <li>Utilizadores e Auditoria (administradores).</li>
                </ol>
            </>
        ),
    },
    {
        id: "visao-geral",
        titulo: "Visão Geral",
        corpo: (
            <>
                <p>
                    Mapa nacional com as 21 províncias e todos os projectos monitorados, representados por marcadores com a cor do estado de execução:
                    <b> Em Caracterização</b>, <b>Aguarda Contrato</b>, <b>Em Execução</b>, <b>Concluído</b>, <b>Suspenso</b> e <b>Outro</b>.
                </p>
                <ul className="list-disc pl-6 mt-4 space-y-1">
                    <li>Use os filtros <b>Província</b>, <b>Município</b> e <b>Projecto</b> no topo; o mapa aproxima-se automaticamente.</li>
                    <li>Os cartões à direita mostram o número de projectos por estado, de acordo com os filtros. Clique num cartão para ver só esse estado.</li>
                    <li>Clique nas etiquetas da legenda (em baixo) para mostrar ou ocultar um estado.</li>
                    <li>Clique num marcador para ver os detalhes e abrir o relatório de monitoramento.</li>
                </ul>
            </>
        ),
    },
    {
        id: "analise",
        titulo: "Análise de Mudanças",
        corpo: (
            <>
                <p>
                    Compara imagens de satélite de duas datas sobre o traçado de cada estrada. Escolha o projecto na lista à esquerda; à direita surgem
                    os dados do projecto (província, município, estado, custos, datas, comprimento e relatório).
                </p>
                <ul className="list-disc pl-6 mt-4 space-y-1">
                    <li>
                        No painel <b>Análise</b> escolha a imagem <b>Antes</b> (lado esquerdo) e a imagem <b>Depois</b> (lado direito) e arraste o divisor
                        no mapa. <b>A data de cada imagem fica sempre visível junto ao divisor.</b>
                    </li>
                    <li>
                        Estão disponíveis as imagens adquiridas pelo GGPEN para o projecto e o histórico do Esri World Imagery Wayback, com a data real de
                        captura obtida dos metadados.
                    </li>
                    <li>Os botões à direita do mapa mostram/ocultam o traçado e permitem medir distâncias.</li>
                </ul>
            </>
        ),
    },
    {
        id: "localizacao",
        titulo: "Localização e Perímetro",
        corpo: (
            <ul className="list-disc pl-6 space-y-1">
                <li>Pesquise endereços ou lugares na caixa «Encontrar endereço ou lugar».</li>
                <li>
                    No painel <b>Coordenadas Geográficas</b> introduza latitude e longitude em graus decimais; use + e − para acrescentar ou remover
                    pontos e carregue em <b>Marcar perímetro</b>. Com 3 ou mais pontos é calculada a área e o perímetro.
                </li>
                <li>O botão de desenho abre as ferramentas para desenhar e medir directamente no mapa.</li>
                <li>Em baixo à direita pode converter as coordenadas do cursor para outros formatos (XY, graus-minutos-segundos, UTM…).</li>
            </ul>
        ),
    },
    {
        id: "alertas",
        titulo: "Alertas — Detecção por Satélite",
        corpo: (
            <p>
                Mostra as camadas construídas detectadas automaticamente (Base, Concreto, Asfalto, Solo exposto, Subbase), com o comprimento medido por
                satélite, o comprimento reportado pelo empreiteiro e a diferença. Quando a diferença é significativa a feição é marcada como
                <b> alerta</b> (contorno vermelho) e aparece no topo da lista de detecções. O popup inclui o relatório de fiscalização.
            </p>
        ),
    },
    ...(MODULOS.repositorio
        ? [
              {
                  id: "repositorio",
                  titulo: "Repositório de Imagens",
                  corpo: <p>Lista as imagens de alta resolução adquiridas para os projectos, com data de aquisição, e permite visualizá-las no mapa.</p>,
              },
          ]
        : []),
    {
        id: "acesso",
        titulo: "Acesso e perfis",
        corpo: (
            <>
                <p>
                    O acesso é feito com utilizador e palavra-passe pessoais, criados pelo administrador. No primeiro acesso (ou depois de uma
                    redefinição) é obrigatório escolher uma palavra-passe nova, com pelo menos 10 caracteres, letras e números. Após 5 tentativas
                    falhadas a conta fica bloqueada durante 15 minutos.
                </p>
                <ul className="list-disc pl-6 mt-4 space-y-1">
                    <li><b>Leitor</b>: consulta todos os módulos.</li>
                    <li><b>Editor</b>: também cadastra e edita projectos{MODULOS.repositorio ? " e adiciona imagens ao repositório" : ""}.</li>
                    <li><b>Administrador</b>: também gere utilizadores e consulta a auditoria (quem entrou, criou, editou ou eliminou).</li>
                </ul>
                <p className="mt-4">A palavra-passe pode ser alterada a qualquer momento no menu do utilizador (canto superior direito).</p>
            </>
        ),
    },
    {
        id: "cadastro",
        titulo: "Cadastro de Projectos",
        corpo: (
            <ul className="list-disc pl-6 space-y-1">
                <li>Preencha o formulário (nome, classificação, estado, localização administrativa, custos, datas, empreiteiro, relatório).</li>
                <li>Clique no mapa para marcar o local — província e município são preenchidos automaticamente — e, se quiser, desenhe o traçado da estrada (a extensão é calculada).</li>
                <li>Os projectos cadastrados aparecem imediatamente na Visão Geral e podem ser editados, eliminados ou exportados em GeoJSON/CSV.</li>
            </ul>
        ),
    },
];

export default function Guia() {
    const contentRef = useRef<HTMLDivElement>(null);
    const ir = (id: string) => document.getElementById(`guia-${id}`)?.scrollIntoView({ behavior: "smooth", block: "start" });

    return (
        <div className="sig-page absolute inset-0 flex" style={{ fontFamily: "Inter, sans-serif" }}>
            <aside className="w-[400px] shrink-0 border-r border-stone-300 flex flex-col overflow-y-auto">
                <div className="bg-gradient-to-r from-[#3b3a95] to-[#5654c9] text-white text-center text-[15px] font-bold tracking-[0.14em] py-4">GUIA DO UTILIZADOR</div>
                <div className="flex-1 min-h-[300px] flex items-center px-1.5">
                    <p className="text-[15px] font-medium text-[#2f2e7a] text-justify leading-relaxed">
                        Este manual é um guia para o uso das funcionalidades da aplicação. A secção Conteúdo direciona para cada capítulo e subcapítulo,
                        redirecionando o leitor ao clicar no título.
                    </p>
                </div>
                <div className="bg-gradient-to-r from-[#3b3a95] to-[#5654c9] text-white text-center text-[15px] font-bold tracking-[0.14em] py-4">CONTEÚDO</div>
                <ul className="py-10 px-5 space-y-3 flex-1">
                    {SECCOES.map((s) => (
                        <li key={s.id}>
                            <button onClick={() => ir(s.id)} className="flex items-center gap-3 text-[17px] font-medium text-[#2f2e7a] hover:text-[#c4703d]">
                                <ArrowRight className="w-5 h-5" /> {s.titulo}
                            </button>
                        </li>
                    ))}
                </ul>
            </aside>
            <div ref={contentRef} className="flex-1 overflow-y-auto sig-scroll">
                <div className="max-w-[1180px] mx-auto px-[92px] py-6 text-[16px] text-stone-800 leading-[2.2]">
                    <h2 className="sig-page-title text-center !text-[40px] mb-14">TECH-GEST: SETIC-FP</h2>
                    {SECCOES.map((s, i) => (
                        <section key={s.id} id={`guia-${s.id}`} className={`scroll-mt-6 ${i ? "mt-16" : ""}`}>
                            {i > 0 && <h3 className="text-[22px] font-semibold text-[#2f2e7a] mb-4">{s.titulo}</h3>}
                            {s.corpo}
                        </section>
                    ))}
                    <div className="h-24" />
                </div>
            </div>
        </div>
    );
}
