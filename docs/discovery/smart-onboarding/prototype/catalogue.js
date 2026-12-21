/* Generated from ../smart-onboarding_CATALOGUE.json (a static prototype cannot fetch a file from file://). Edit the JSON, then regenerate. */
window.CATALOGUE = {
  "version": 1,
  "updated": "2026-12-21",
  "status": "Draft. Pesquisa em fontes públicas; nenhuma entrada foi revisada por um dono de negócio.",
  "legend": {
    "✓": "respaldado por fonte pública",
    "~": "julgamento, a confirmar com um dono do negócio",
    "n/a": "sem sugestões"
  },
  "rules": [
    "uses.room lista alternativas: o serviço usa UMA das salas listadas (ex.: Cabine de tatuagem ou Maca). uses.equip lista o que o serviço precisa. Cada tipo de equipamento em uses.equip vira um requisito próprio com rótulo (TD72, história 4: até 4 por tipo, rótulos únicos, no máximo 8 unidades); os tipos de sala continuam alternativas num único requisito.",
    "uses diz o que o serviço precisa; se isso limita a agenda é resposta do gerente (Não: cada profissional tem o seu).",
    "Nenhum preço. Nenhum fato sobre o negócio do gerente: só 'costuma usar'.",
    "Uma etapa precisa de ao menos um recurso (ServiceLeg: requires-resource-requirement, fonte `service-leg`). Uma etapa com staff=false só vale se o gerente tiver a sala ou o equipamento listado; senão o serviço fica sem etapas.",
    "O gerente pode manter, mudar ou tirar qualquer sugestão; as escolhas ficam no rascunho e o rascunho guarda as sugestões resolvidas (regra de pinning).",
    "Este arquivo é dono de: serviços sugeridos (nome, minutos, uses, stages), salas e equipamentos (exemplos de tipo), sinônimos, rótulo e parte do texto (copy) de Salão, Barbearia, Clínica médica, Odontologia e Tatuagem. Ficam no HTML do protótipo (objeto CATS): padrão de quem atende (who: space só em Aluguel e Coworking), ícone, buffer sugerido, modelo recomendado e a maior parte do texto. Os campos spaces, gear e services que ainda restam no CATS do HTML são dados mortos, sobrescritos por este arquivo, e devem ser podados.",
    "2026-12-21: lista ampliada (até 5 serviços, 4 salas e 4 equipamentos por categoria). Cada item novo foi pesquisado e depois conferido por um verificador independente na página original; ✓ = achado em página, ~ = julgamento. `kindConfidence` marca a confiança de cada sala ou equipamento acrescentado; `sources` por serviço lista as páginas conferidas. Uma sala ou equipamento só entra se algum serviço o usa."
  ],
  "sources": {
    "anvisa-tatuagem": {
      "title": "Anvisa — tatuagem e piercing",
      "url": "https://www.gov.br/anvisa/pt-br/assuntos/servicosdesaude/saloes-tatuagens-creches/tatuagem-e-piercing"
    },
    "contabilizei-tatuagem": {
      "title": "Contabilizei — estúdio de tatuagem",
      "url": "https://www.contabilizei.com.br/contabilidade-online/como-abrir-um-estudio-de-tatuagem/"
    },
    "webmotors-lavagem": {
      "title": "Webmotors — lavagem de carro",
      "url": "https://www.webmotors.com.br/servicos-automotivos/lavagem-de-carro?lkid=4015"
    },
    "tenda-lava-rapido": {
      "title": "Tenda Atacado — como abrir um lava-rápido",
      "url": "https://www.tendaatacado.com.br/dicas/como-abrir-um-lava-rapido-passos-essenciais-para-comecar-seu-negocio/"
    },
    "sebrae-barbearia": {
      "title": "Sebrae — barbearia",
      "url": "https://sebrae.com.br/Sebrae/Portal%20Sebrae/Arquivos/novos_negocios_BARBEARIA.pdf"
    },
    "cronoshare-barbearia": {
      "title": "Cronoshare/Booksy — durações em barbearias",
      "url": "https://www.cronoshare.com.br/quanto-custa/servicos-barbearia"
    },
    "wella-coloracao": {
      "title": "Wella — tempo de pausa da coloração",
      "url": "https://www.wella.com/br/tire-suas-duvidas-antes-de-pintar-o-cabelo"
    },
    "petz-estrutura": {
      "title": "Petz — estrutura de banho e tosa",
      "url": "https://www.petz.com.br/blog/estrutura-de-banho-e-tosa/amp/"
    },
    "bling-pet": {
      "title": "Bling — lista para montar um pet shop",
      "url": "https://blog.bling.com.br/lista-produtos-montar-pet-shop/"
    },
    "sp-odontologia": {
      "title": "Prefeitura de São Paulo — atividade odontológica",
      "url": "https://www.prefeitura.sp.gov.br/cidade/secretarias/upload/atividade_odontologica.pdf"
    },
    "jornalcontabil-estetica": {
      "title": "Jornal Contábil — clínica de estética",
      "url": "https://jornalcontabil.com.br/noticia/quanto-custa-o-que-e-necessario-e-quais-aparelhos-sao-necessarios-para-montar-uma-clinica-de-estetica/amp/"
    },
    "fourseasons-spa": {
      "title": "Four Seasons Megève — experiências de spa (esfoliação 30 min + massagem 60 min)",
      "url": "https://fourseasons.com/megeve/spa/spa-experiences"
    },
    "projuris-advocacia": {
      "title": "Projuris — atendimento ao cliente na advocacia",
      "url": "https://www.projuris.com.br/blog/guia-atendimento-ao-cliente-na-advocacia/"
    },
    "mercadopago-unhas": {
      "title": "Mercado Pago — salão de unhas",
      "url": "https://www.mercadopago.com.br/blog/passo-passo-abrir-salao-unhas"
    },
    "sebraepr-unha-gel": {
      "title": "Sebrae PR — unha em gel",
      "url": "https://sebraepr.com.br/comunidade/artigo/unha-em-gel-decorada-como-lucrar-com-essa-tendencia"
    },
    "zaask-estudio": {
      "title": "Zaask — aluguel de estúdio fotográfico",
      "url": "https://www.zaask.pt/quanto-custa/alugar-estudio-fotografia"
    },
    "wework-salas": {
      "title": "WeWork — salas de reunião por hora",
      "url": "https://www.wework.com/pt-BR/solutions/meeting-rooms?capacity=1"
    },
    "regus": {
      "title": "Regus — coworking",
      "url": "https://www.regus.com/pt/coworking"
    },
    "arena-lounge": {
      "title": "Arena Lounge — quadras, churrasqueiras e eventos",
      "url": "https://wellhub.com/pt-br/search/partners/arena-lounge-sports-e-eventos-centro/"
    },
    "lojadomecanico-alinhamento": {
      "title": "Loja do Mecânico — alinhamento e balanceamento",
      "url": "https://www.lojadomecanico.com.br/blog/alinhamento-e-balanceamento-manutencao-automotiva/"
    },
    "cora-vet": {
      "title": "Cora — como montar uma clínica veterinária",
      "url": "https://www.cora.com.br/blog/como-montar-clinica-veterinaria/"
    },
    "cfmv-1275": {
      "title": "CFMV — Resolução 1275",
      "url": "https://www.cfmv.gov.br/wp-content/uploads/2022/05/Resolucao1275_ComentadaFinal.pdf"
    },
    "service-leg": {
      "title": "Ikaro — ServiceLeg exige ao menos um requisito por etapa",
      "url": "apps/backend/src/contexts/booking/domain/service-leg.ts"
    },
    "webmotors-com-br-ab92a": {
      "title": "webmotors.com.br",
      "url": "https://www.webmotors.com.br/servicos-automotivos/higienizacao-automotiva"
    },
    "webmotors-com-br-97bac": {
      "title": "webmotors.com.br",
      "url": "https://www.webmotors.com.br/servicos-automotivos/revisao-do-carro"
    },
    "crmves-org-br-1c420": {
      "title": "crmves.org.br",
      "url": "https://www.crmves.org.br/wp-content/uploads/2022/10/Questionario-clinica-1275-19.pdf"
    },
    "crmvrj-org-br-a630c": {
      "title": "crmvrj.org.br",
      "url": "https://crmvrj.org.br/wp-content/uploads/2024/12/checklist_res_1275.pdf"
    },
    "booksy-com-90afd": {
      "title": "booksy.com",
      "url": "https://booksy.com/pt-br/383225_studio-lumina_saloes-de-beleza_1047773_sao-paulo"
    },
    "booksy-com-65fdd": {
      "title": "booksy.com",
      "url": "https://booksy.com/pt-br/72458_nogueiras-barbearia_barbearias_580256_araucaria"
    },
    "koalendar-com-8ce40": {
      "title": "koalendar.com",
      "url": "https://koalendar.com/pt-br/blog/como-abrir-salao-de-manicure"
    },
    "fresha-com-b0dbd": {
      "title": "fresha.com",
      "url": "https://www.fresha.com/lp/en/tt/manicures/in/br-ceil%C3%A2ndia/bras%C3%ADlia"
    },
    "sistemas-cfm-org-br-1a2fa": {
      "title": "sistemas.cfm.org.br",
      "url": "https://sistemas.cfm.org.br/normas/arquivos/pareceres/SC/2025/2_2025.pdf"
    },
    "telemedicinamorsch-com-br-fb110": {
      "title": "telemedicinamorsch.com.br",
      "url": "https://telemedicinamorsch.com.br/blog/como-e-feito-o-eletrocardiograma-para-que-serve"
    },
    "rededorsaoluiz-com-br-c2b57": {
      "title": "rededorsaoluiz.com.br",
      "url": "https://www.rededorsaoluiz.com.br/hospital/coracaodobrasil/exames-e-procedimentos/cardiologicos/eletrocardiograma"
    },
    "rededorsaoluiz-com-br-97ebe": {
      "title": "rededorsaoluiz.com.br",
      "url": "https://www.rededorsaoluiz.com.br/hospital/esperanca-recife/exames-e-procedimentos/ultrassonografia/ultrassonografia-abdome-total-abdome-superior-rins-bexiga-aorta-veia-cava-inferior-adrenais"
    },
    "prefeitura-sp-gov-br-7ec77": {
      "title": "prefeitura.sp.gov.br",
      "url": "https://www.prefeitura.sp.gov.br/cidade/secretarias/upload/atividade_odontologica.pdf"
    },
    "rededorsaoluiz-com-br-09d57": {
      "title": "rededorsaoluiz.com.br",
      "url": "https://www.rededorsaoluiz.com.br/hospital/biocor/exames-e-procedimentos/raio-x/raio-x-panoramica-mandibula-ortopantomografia"
    },
    "tuasaude-com-67504": {
      "title": "tuasaude.com",
      "url": "https://www.tuasaude.com/riscos-da-fotodepilacao/"
    },
    "catracalivre-com-br-95089": {
      "title": "catracalivre.com.br",
      "url": "https://catracalivre.com.br/saude-bem-estar/quanto-custa-fazer-depilacao-a-laser-completa/"
    },
    "emiliano-com-br-dc9fa": {
      "title": "emiliano.com.br",
      "url": "https://emiliano.com.br/wp-content/uploads/2016/10/emiliano.com.br-the-spa-menu-spa-santapele-sp-2020.pdf"
    }
  },
  "categories": {
    "wash": {
      "rooms": [
        "Box"
      ],
      "equipment": [
        "Politriz"
      ],
      "confidence": "~",
      "sources": [
        "webmotors-lavagem",
        "tenda-lava-rapido"
      ],
      "note": "Simples, completa e higienização são os tipos padrão; politriz é citada como equipamento indispensável. Vitrificação não encontrada.",
      "services": [
        {
          "id": "simple",
          "name": "Lavagem simples",
          "minutes": 30,
          "uses": {
            "room": [
              "Box"
            ],
            "equip": []
          },
          "confidence": "✓"
        },
        {
          "id": "complete",
          "name": "Lavagem completa",
          "minutes": 60,
          "uses": {
            "room": [
              "Box"
            ],
            "equip": []
          },
          "confidence": "✓"
        },
        {
          "id": "polish",
          "name": "Polimento",
          "minutes": 120,
          "uses": {
            "room": [
              "Box"
            ],
            "equip": [
              "Politriz"
            ]
          },
          "confidence": "~",
          "note": "Duração e uso da politriz por julgamento."
        },
        {
          "id": "interior-detailing",
          "name": "Higienização interna",
          "minutes": 180,
          "uses": {
            "room": [
              "Box"
            ],
            "equip": []
          },
          "confidence": "✓",
          "sources": [
            "webmotors-com-br-ab92a"
          ],
          "note": "Duração média de 3 h (faixa de 2 a 6 h) em guia de estética automotiva; o Box é julgamento."
        },
        {
          "id": "dry-wash",
          "name": "Lavagem a seco",
          "minutes": 45,
          "uses": {
            "room": [
              "Box"
            ],
            "equip": []
          },
          "confidence": "~",
          "note": "A mesma página dá 2 h no topo e 30 a 60 min no FAQ; 45 min é julgamento."
        }
      ]
    },
    "salon": {
      "label": "Salão de beleza",
      "rooms": [
        "Cadeira"
      ],
      "equipment": [
        "Lavatório"
      ],
      "confidence": "~",
      "sources": [
        "sebrae-barbearia",
        "wella-coloracao"
      ],
      "note": "Cadeira é básica; o uso do lavatório por serviço é julgamento. O tempo de pausa da coloração é do fabricante (30–45 min); nenhuma fonte descreve como o salão usa a pausa para atender outro cliente.",
      "copy": {
        "stageEx": "aplicar a tinta, esperar e lavar",
        "example": "Ex.: Cortes, coloração e escova, com hora marcada."
      },
      "services": [
        {
          "id": "cut",
          "name": "Corte",
          "minutes": 45,
          "uses": {
            "room": [
              "Cadeira"
            ],
            "equip": [
              "Lavatório"
            ]
          },
          "confidence": "~",
          "note": "Num salão o corte costuma incluir lavagem."
        },
        {
          "id": "color",
          "name": "Coloração",
          "minutes": 100,
          "uses": {
            "room": [
              "Cadeira"
            ],
            "equip": [
              "Lavatório"
            ]
          },
          "confidence": "~",
          "note": "Etapas sugeridas; a pausa libera o profissional mas mantém a cadeira.",
          "stages": [
            {
              "name": "Aplicação",
              "minutes": 30,
              "gapAfter": 0,
              "staff": true,
              "uses": {
                "room": [
                  "Cadeira"
                ],
                "equip": []
              }
            },
            {
              "name": "Pausa",
              "minutes": 40,
              "gapAfter": 0,
              "staff": false,
              "uses": {
                "room": [
                  "Cadeira"
                ],
                "equip": []
              }
            },
            {
              "name": "Lavagem e finalização",
              "minutes": 30,
              "gapAfter": 0,
              "staff": true,
              "uses": {
                "room": [
                  "Cadeira"
                ],
                "equip": [
                  "Lavatório"
                ]
              }
            }
          ]
        },
        {
          "id": "blowdry",
          "name": "Escova",
          "minutes": 60,
          "uses": {
            "room": [
              "Cadeira"
            ],
            "equip": [
              "Lavatório"
            ]
          },
          "confidence": "✓",
          "sources": [
            "booksy-com-90afd"
          ],
          "note": "Duração vista em salões reais; é a duração de um salão, não um padrão (faixa típica maior). O uso do lavatório é julgamento."
        },
        {
          "id": "keratin",
          "name": "Progressiva",
          "minutes": 120,
          "uses": {
            "room": [
              "Cadeira"
            ],
            "equip": [
              "Lavatório"
            ]
          },
          "confidence": "✓",
          "sources": [
            "booksy-com-65fdd",
            "booksy-com-90afd"
          ],
          "note": "Duração vista em salões reais; é a duração de um salão, não um padrão (faixa típica maior). O uso do lavatório é julgamento."
        },
        {
          "id": "hair-treatment",
          "name": "Hidratação / tratamento capilar",
          "minutes": 40,
          "uses": {
            "room": [
              "Cadeira"
            ],
            "equip": [
              "Lavatório"
            ]
          },
          "confidence": "✓",
          "sources": [
            "booksy-com-65fdd",
            "booksy-com-90afd"
          ],
          "note": "Duração vista em salões reais; é a duração de um salão, não um padrão (faixa típica maior). O uso do lavatório é julgamento."
        }
      ]
    },
    "barber": {
      "label": "Barbearia",
      "copyFrom": "salon",
      "synonyms": [
        "barbeiro",
        "barbearia",
        "barba",
        "corte masculino"
      ],
      "rooms": [
        "Cadeira"
      ],
      "equipment": [],
      "confidence": "✓",
      "sources": [
        "cronoshare-barbearia",
        "sebrae-barbearia"
      ],
      "note": "Durações de barbearias reais: corte 30 min, barba 30–50 min, combo 60 min. Nenhuma fonte exige lavatório.",
      "copy": {
        "emoji": "💈",
        "art": "uma barbearia",
        "stageEx": "cortar e depois fazer a barba",
        "example": "Ex.: Corte, barba e o combo dos dois, com hora marcada.",
        "spaceWhy": "Se dois barbeiros dividem a mesma cadeira, só um atende por vez.",
        "gearWhy": "Só vale se apenas um atendimento pode usá-lo por vez."
      },
      "services": [
        {
          "id": "cut",
          "name": "Corte",
          "minutes": 30,
          "uses": {
            "room": [
              "Cadeira"
            ],
            "equip": []
          },
          "confidence": "✓"
        },
        {
          "id": "beard",
          "name": "Barba",
          "minutes": 30,
          "uses": {
            "room": [
              "Cadeira"
            ],
            "equip": []
          },
          "confidence": "✓"
        },
        {
          "id": "combo",
          "name": "Corte e barba",
          "minutes": 60,
          "uses": {
            "room": [
              "Cadeira"
            ],
            "equip": []
          },
          "confidence": "✓"
        },
        {
          "id": "beard-therapy",
          "name": "Barboterapia",
          "minutes": 40,
          "uses": {
            "room": [
              "Cadeira"
            ],
            "equip": []
          },
          "confidence": "✓",
          "sources": [
            "booksy-com-65fdd"
          ],
          "note": "Duração vista em duas barbearias: 30 a 40 min."
        },
        {
          "id": "eyebrow",
          "name": "Sobrancelha",
          "minutes": 15,
          "uses": {
            "room": [
              "Cadeira"
            ],
            "equip": []
          },
          "confidence": "✓",
          "sources": [
            "booksy-com-65fdd"
          ],
          "note": "15 a 20 min em duas barbearias."
        }
      ]
    },
    "pet": {
      "rooms": [
        "Mesa de tosa"
      ],
      "equipment": [
        "Banheira"
      ],
      "confidence": "~",
      "sources": [
        "petz-estrutura",
        "bling-pet"
      ],
      "note": "Banho e tosa são o serviço central; banheira e mesa de tosa são a base. Banho de 30–60 min; tempo por porte não encontrado.",
      "services": [
        {
          "id": "bath",
          "name": "Banho",
          "minutes": 45,
          "uses": {
            "room": [],
            "equip": [
              "Banheira"
            ]
          },
          "confidence": "✓"
        },
        {
          "id": "bath-groom",
          "name": "Banho e tosa",
          "minutes": 90,
          "uses": {
            "room": [
              "Mesa de tosa"
            ],
            "equip": [
              "Banheira"
            ]
          },
          "confidence": "~",
          "note": "A banheira é liberada depois do banho; a mesa só é usada na tosa.",
          "stages": [
            {
              "name": "Banho",
              "minutes": 45,
              "gapAfter": 0,
              "staff": true,
              "uses": {
                "room": [],
                "equip": [
                  "Banheira"
                ]
              }
            },
            {
              "name": "Tosa",
              "minutes": 45,
              "gapAfter": 0,
              "staff": true,
              "uses": {
                "room": [
                  "Mesa de tosa"
                ],
                "equip": []
              }
            }
          ]
        },
        {
          "id": "hygienic-grooming",
          "name": "Tosa higiênica",
          "minutes": 30,
          "uses": {
            "room": [
              "Mesa de tosa"
            ],
            "equip": []
          },
          "confidence": "~",
          "note": "Tipo de serviço real (GetNinjas), sem minutos publicados; duração é julgamento."
        },
        {
          "id": "bath-hydration",
          "name": "Banho com hidratação",
          "minutes": 60,
          "uses": {
            "room": [],
            "equip": [
              "Banheira"
            ]
          },
          "confidence": "~",
          "note": "Tipo de serviço real, sem minutos publicados; duração é julgamento."
        }
      ]
    },
    "clinic": {
      "label": "Clínica médica",
      "synonyms": [
        "medico",
        "fisioterapia",
        "psicologia",
        "psicologo",
        "nutricao",
        "nutricionista",
        "consultorio"
      ],
      "rooms": [
        "Consultório",
        "Sala de procedimentos"
      ],
      "equipment": [
        "Eletrocardiógrafo",
        "Aparelho de ultrassom"
      ],
      "confidence": "~",
      "sources": [
        "sp-odontologia",
        "sistemas-cfm-org-br-1a2fa"
      ],
      "note": "Separada de Odontologia: 'Limpeza' e 'Raio-X' só fazem sentido para dentistas.",
      "copy": {
        "emoji": "🩺",
        "art": "uma clínica",
        "stageEx": "triagem e depois consulta",
        "example": "Ex.: Consulta e retorno, com hora marcada."
      },
      "services": [
        {
          "id": "consult",
          "name": "Consulta",
          "minutes": 30,
          "uses": {
            "room": [
              "Consultório"
            ],
            "equip": []
          },
          "confidence": "~"
        },
        {
          "id": "return",
          "name": "Retorno",
          "minutes": 20,
          "uses": {
            "room": [
              "Consultório"
            ],
            "equip": []
          },
          "confidence": "~"
        },
        {
          "id": "ecg",
          "name": "Eletrocardiograma (ECG)",
          "minutes": 15,
          "uses": {
            "room": [
              "Consultório",
              "Sala de procedimentos"
            ],
            "equip": [
              "Eletrocardiógrafo"
            ]
          },
          "confidence": "✓",
          "sources": [
            "rededorsaoluiz-com-br-c2b57",
            "telemedicinamorsch-com-br-fb110"
          ],
          "note": "Exame de 5 a 15 min em duas fontes; sala e aparelho são julgamento."
        },
        {
          "id": "ultrasound",
          "name": "Ultrassonografia",
          "minutes": 30,
          "uses": {
            "room": [
              "Consultório",
              "Sala de procedimentos"
            ],
            "equip": [
              "Aparelho de ultrassom"
            ]
          },
          "confidence": "✓",
          "sources": [
            "rededorsaoluiz-com-br-97ebe"
          ],
          "note": "15 a 30 min (abdome) em fonte hospitalar; só para clínicas que têm o aparelho."
        }
      ],
      "kindConfidence": {
        "Sala de procedimentos": "✓",
        "Eletrocardiógrafo": "~",
        "Aparelho de ultrassom": "~"
      }
    },
    "dentist": {
      "label": "Odontologia",
      "copyFrom": "clinic",
      "synonyms": [
        "dentista",
        "odonto",
        "odontologia",
        "ortodontia"
      ],
      "rooms": [
        "Consultório",
        "Sala de raio-X"
      ],
      "equipment": [
        "Raio-X"
      ],
      "confidence": "~",
      "sources": [
        "sp-odontologia",
        "prefeitura-sp-gov-br-7ec77"
      ],
      "note": "A cadeira odontológica faz parte do consultório. Raio-X é opcional e regulado; só limita a agenda se for compartilhado.",
      "copy": {
        "emoji": "🦷",
        "art": "um consultório odontológico",
        "example": "Ex.: Avaliação, limpeza e restaurações, com hora marcada.",
        "spaceWhy": "Se dois dentistas dividem um consultório, só um atende por vez.",
        "gearWhy": "Se só há um aparelho de Raio-X, o paciente seguinte espera."
      },
      "services": [
        {
          "id": "eval",
          "name": "Avaliação inicial",
          "minutes": 30,
          "uses": {
            "room": [
              "Consultório"
            ],
            "equip": [
              "Raio-X"
            ]
          },
          "confidence": "~",
          "note": "Costuma incluir radiografia."
        },
        {
          "id": "cleaning",
          "name": "Limpeza",
          "minutes": 45,
          "uses": {
            "room": [
              "Consultório"
            ],
            "equip": []
          },
          "confidence": "✓"
        },
        {
          "id": "panoramic-xray",
          "name": "Radiografia panorâmica",
          "minutes": 20,
          "uses": {
            "room": [
              "Sala de raio-X"
            ],
            "equip": [
              "Raio-X"
            ]
          },
          "confidence": "✓",
          "sources": [
            "prefeitura-sp-gov-br-7ec77",
            "rededorsaoluiz-com-br-09d57"
          ],
          "note": "Até 20 min; sala exclusiva de raio-X com um aparelho por sala (norma municipal de SP)."
        },
        {
          "id": "whitening",
          "name": "Clareamento em consultório",
          "minutes": 90,
          "uses": {
            "room": [
              "Consultório"
            ],
            "equip": []
          },
          "confidence": "~",
          "note": "Sem duração em fonte aberta; 60 a 90 min é típico, não confirmado."
        },
        {
          "id": "root-canal",
          "name": "Tratamento de canal (sessão)",
          "minutes": 60,
          "uses": {
            "room": [
              "Consultório"
            ],
            "equip": []
          },
          "confidence": "~",
          "note": "Sem duração verificada; a sessão varia muito."
        }
      ],
      "kindConfidence": {
        "Sala de raio-X": "✓"
      }
    },
    "spa": {
      "rooms": [
        "Sala de massagem",
        "Cabine de estética"
      ],
      "equipment": [
        "Luz pulsada"
      ],
      "confidence": "~",
      "sources": [
        "jornalcontabil-estetica",
        "fourseasons-spa",
        "catracalivre-com-br-95089",
        "tuasaude-com-67504"
      ],
      "note": "Massagem e esfoliação aparecem juntas em pacotes de spa (esfoliação 30 min + massagem 60 min). Radiofrequência foi tirada: só fontes de marketing. Sem dados de layout de salas.",
      "services": [
        {
          "id": "massage",
          "name": "Massagem",
          "minutes": 60,
          "uses": {
            "room": [
              "Sala de massagem"
            ],
            "equip": []
          },
          "confidence": "✓"
        },
        {
          "id": "facial",
          "name": "Limpeza de pele",
          "minutes": 60,
          "uses": {
            "room": [
              "Cabine de estética"
            ],
            "equip": []
          },
          "confidence": "~"
        },
        {
          "id": "full",
          "name": "Tratamento completo",
          "minutes": 110,
          "uses": {
            "room": [
              "Sala de massagem"
            ],
            "equip": []
          },
          "confidence": "~",
          "note": "Etapas sugeridas; o descanso mantém a sala mas libera o profissional.",
          "stages": [
            {
              "name": "Esfoliação",
              "minutes": 30,
              "gapAfter": 0,
              "staff": true,
              "uses": {
                "room": [
                  "Sala de massagem"
                ],
                "equip": []
              }
            },
            {
              "name": "Envoltório e descanso",
              "minutes": 20,
              "gapAfter": 0,
              "staff": false,
              "uses": {
                "room": [
                  "Sala de massagem"
                ],
                "equip": []
              }
            },
            {
              "name": "Massagem",
              "minutes": 60,
              "gapAfter": 0,
              "staff": true,
              "uses": {
                "room": [
                  "Sala de massagem"
                ],
                "equip": []
              }
            }
          ]
        },
        {
          "id": "lymphatic-drainage",
          "name": "Drenagem linfática",
          "minutes": 60,
          "uses": {
            "room": [
              "Sala de massagem",
              "Cabine de estética"
            ],
            "equip": []
          },
          "confidence": "✓",
          "sources": [
            "emiliano-com-br-dc9fa"
          ],
          "note": "60 min em um cardápio de spa; é uma única fonte."
        },
        {
          "id": "ipl-hair-removal",
          "name": "Depilação a luz pulsada",
          "minutes": 30,
          "uses": {
            "room": [
              "Cabine de estética"
            ],
            "equip": [
              "Luz pulsada"
            ]
          },
          "confidence": "✓",
          "sources": [
            "tuasaude-com-67504"
          ],
          "note": "Cerca de 30 min para luz pulsada; varia com a área do corpo."
        }
      ],
      "kindConfidence": {
        "Luz pulsada": "✓"
      }
    },
    "law": {
      "rooms": [
        "Sala de reunião"
      ],
      "equipment": [],
      "confidence": "~",
      "sources": [
        "projuris-advocacia"
      ],
      "note": "A consulta inicial por videochamada é comum e é um serviço separado, normalmente pago. Revisão de contrato não é, em geral, um agendamento.",
      "services": [
        {
          "id": "consult-in",
          "name": "Consulta inicial presencial",
          "minutes": 60,
          "uses": {
            "room": [
              "Sala de reunião"
            ],
            "equip": []
          },
          "confidence": "~"
        },
        {
          "id": "consult-online",
          "name": "Consulta online",
          "minutes": 45,
          "uses": {
            "room": [],
            "equip": []
          },
          "confidence": "~"
        },
        {
          "id": "contract-signing",
          "name": "Assinatura de contrato e procuração",
          "minutes": 30,
          "uses": {
            "room": [
              "Sala de reunião"
            ],
            "equip": []
          },
          "confidence": "~",
          "note": "A etapa de formalização existe; duração e sala são julgamento."
        }
      ]
    },
    "nails": {
      "rooms": [
        "Bancada",
        "Cadeira de pedicure"
      ],
      "equipment": [
        "Cabine UV/LED"
      ],
      "confidence": "✓",
      "sources": [
        "mercadopago-unhas",
        "sebraepr-unha-gel",
        "koalendar-com-8ce40"
      ],
      "note": "Esmaltação em gel e alongamento são os serviços mais citados; a cabine UV/LED é necessária para curar o gel nos dois. Normalmente cada profissional tem a sua, então a resposta comum é Não.",
      "services": [
        {
          "id": "gel-polish",
          "name": "Esmaltação em gel",
          "minutes": 60,
          "uses": {
            "room": [
              "Bancada"
            ],
            "equip": [
              "Cabine UV/LED"
            ]
          },
          "confidence": "✓"
        },
        {
          "id": "gel-extension",
          "name": "Alongamento em gel",
          "minutes": 120,
          "uses": {
            "room": [
              "Bancada"
            ],
            "equip": [
              "Cabine UV/LED"
            ]
          },
          "confidence": "✓"
        },
        {
          "id": "manicure",
          "name": "Manicure",
          "minutes": 45,
          "uses": {
            "room": [
              "Bancada"
            ],
            "equip": []
          },
          "confidence": "✓",
          "sources": [
            "booksy-com-90afd",
            "fresha-com-b0dbd"
          ],
          "note": "45 min em dois salões; faixa típica 40 a 60."
        },
        {
          "id": "pedicure",
          "name": "Pedicure",
          "minutes": 50,
          "uses": {
            "room": [
              "Cadeira de pedicure"
            ],
            "equip": []
          },
          "confidence": "✓",
          "sources": [
            "booksy-com-90afd"
          ],
          "note": "50 min em um salão (faixa 45 a 60); a cadeira de pedicure vem de guia de salão."
        },
        {
          "id": "extension-maintenance",
          "name": "Manutenção de alongamento",
          "minutes": 60,
          "uses": {
            "room": [
              "Bancada"
            ],
            "equip": []
          },
          "confidence": "~",
          "note": "1 h em um salão, mas a fonte fala de esmaltação tradicional; não ligamos à cabine UV/LED."
        }
      ],
      "kindConfidence": {
        "Cadeira de pedicure": "✓"
      }
    },
    "tattoo": {
      "rooms": [
        "Cabine de tatuagem",
        "Maca"
      ],
      "equipment": [
        "Máquina de tatuagem"
      ],
      "confidence": "~",
      "sources": [
        "anvisa-tatuagem",
        "contabilizei-tatuagem"
      ],
      "note": "Sessão média de cerca de 2 horas. A máquina é necessária na sessão; só limita a agenda se for compartilhada. Remoção a laser não é padrão em estúdios (serviço de clínica de estética) e ficou de fora. Nenhuma fonte trata de cabine individual ou compartilhada.",
      "copy": {
        "gearWhy": "Se há dois tatuadores e uma só máquina, o segundo espera."
      },
      "services": [
        {
          "id": "session",
          "name": "Sessão de tatuagem",
          "minutes": 120,
          "uses": {
            "room": [
              "Cabine de tatuagem",
              "Maca"
            ],
            "equip": [
              "Máquina de tatuagem"
            ]
          },
          "confidence": "✓"
        },
        {
          "id": "piercing",
          "name": "Piercing",
          "minutes": 30,
          "uses": {
            "room": [
              "Cabine de tatuagem",
              "Maca"
            ],
            "equip": []
          },
          "confidence": "~"
        },
        {
          "id": "small-tattoo",
          "name": "Tatuagem pequena",
          "minutes": 60,
          "uses": {
            "room": [
              "Cabine de tatuagem",
              "Maca"
            ],
            "equip": [
              "Máquina de tatuagem"
            ]
          },
          "confidence": "~",
          "note": "Tatuagens pequenas existem, sem duração publicada; 60 min é julgamento (faixa de 30 a 90)."
        }
      ]
    },
    "photo": {
      "rooms": [
        "Estúdio"
      ],
      "equipment": [],
      "confidence": "~",
      "sources": [
        "zaask-estudio"
      ],
      "note": "Estúdios são alugados por hora com fundo infinito e iluminação incluídos, então a iluminação não limita a agenda.",
      "services": [
        {
          "id": "shoot",
          "name": "Ensaio",
          "minutes": 90,
          "uses": {
            "room": [
              "Estúdio"
            ],
            "equip": []
          },
          "confidence": "~"
        },
        {
          "id": "product",
          "name": "Sessão de produto",
          "minutes": 120,
          "uses": {
            "room": [
              "Estúdio"
            ],
            "equip": []
          },
          "confidence": "~"
        },
        {
          "id": "newborn",
          "name": "Ensaio newborn",
          "minutes": 180,
          "uses": {
            "room": [
              "Estúdio"
            ],
            "equip": []
          },
          "confidence": "~",
          "note": "De 2 a 4 h é plausível, mas a fonte estava fora do ar na checagem."
        },
        {
          "id": "maternity",
          "name": "Ensaio gestante",
          "minutes": 120,
          "uses": {
            "room": [
              "Estúdio"
            ],
            "equip": []
          },
          "confidence": "~",
          "note": "Duração é julgamento; pode ser feito em estúdio, em casa ou ao ar livre."
        }
      ]
    },
    "cowork": {
      "rooms": [
        "Sala de reunião",
        "Sala de treinamento"
      ],
      "equipment": [],
      "confidence": "✓",
      "sources": [
        "wework-salas",
        "regus"
      ],
      "note": "Salas de reunião por hora são o produto padrão; TV e projetor vêm com a sala. Estação de trabalho (mesa aberta) ficou de fora: atende várias pessoas ao mesmo tempo (fora do escopo). Cabine de chamadas não foi encontrada em coworkings brasileiros.",
      "services": [
        {
          "id": "meeting",
          "name": "Sala de reunião (1 hora)",
          "minutes": 60,
          "uses": {
            "room": [
              "Sala de reunião"
            ],
            "equip": []
          },
          "confidence": "✓"
        },
        {
          "id": "training",
          "name": "Sala de treinamento (meio período)",
          "minutes": 240,
          "uses": {
            "room": [
              "Sala de treinamento"
            ],
            "equip": []
          },
          "confidence": "~"
        },
        {
          "id": "meeting-half-day",
          "name": "Sala de reunião (meio período)",
          "minutes": 240,
          "uses": {
            "room": [
              "Sala de reunião"
            ],
            "equip": []
          },
          "confidence": "~",
          "note": "O produto \"meio período\" existe em coworkings; as 4 h são inferidas do preço."
        },
        {
          "id": "meeting-full-day",
          "name": "Sala de reunião (dia inteiro)",
          "minutes": 480,
          "uses": {
            "room": [
              "Sala de reunião"
            ],
            "equip": []
          },
          "confidence": "~",
          "note": "O produto \"dia\" existe; as 8 h são inferidas."
        }
      ]
    },
    "rental": {
      "rooms": [
        "Quadra",
        "Salão de festas"
      ],
      "equipment": [
        "Churrasqueira"
      ],
      "confidence": "~",
      "sources": [
        "arena-lounge"
      ],
      "note": "Quadras são alugadas por hora; arenas costumam ter churrasqueiras e salão de festas. Regras variam por local.",
      "services": [
        {
          "id": "court",
          "name": "Quadra (1 hora)",
          "minutes": 60,
          "uses": {
            "room": [
              "Quadra"
            ],
            "equip": []
          },
          "confidence": "✓"
        },
        {
          "id": "hall",
          "name": "Salão de festas (4 horas)",
          "minutes": 240,
          "uses": {
            "room": [
              "Salão de festas"
            ],
            "equip": [
              "Churrasqueira"
            ]
          },
          "confidence": "~"
        }
      ]
    },
    "garage": {
      "rooms": [
        "Elevador"
      ],
      "equipment": [
        "Alinhador",
        "Balanceadora"
      ],
      "confidence": "✓",
      "sources": [
        "lojadomecanico-alinhamento"
      ],
      "note": "Alinhamento exige elevador, rampa ou vala, mais o alinhador; balanceamento é outro serviço, com máquina própria.",
      "services": [
        {
          "id": "oil",
          "name": "Troca de óleo",
          "minutes": 45,
          "uses": {
            "room": [
              "Elevador"
            ],
            "equip": []
          },
          "confidence": "~"
        },
        {
          "id": "alignment",
          "name": "Alinhamento",
          "minutes": 45,
          "uses": {
            "room": [
              "Elevador"
            ],
            "equip": [
              "Alinhador"
            ]
          },
          "confidence": "✓"
        },
        {
          "id": "balancing",
          "name": "Balanceamento",
          "minutes": 30,
          "uses": {
            "room": [],
            "equip": [
              "Balanceadora"
            ]
          },
          "confidence": "✓"
        },
        {
          "id": "general-service",
          "name": "Revisão geral",
          "minutes": 120,
          "uses": {
            "room": [
              "Elevador"
            ],
            "equip": []
          },
          "confidence": "✓",
          "sources": [
            "webmotors-com-br-97bac"
          ],
          "note": "Duração média de 2 h; o elevador é julgamento (inspeção de freios e suspensão)."
        },
        {
          "id": "brake-pads",
          "name": "Troca de pastilhas de freio",
          "minutes": 90,
          "uses": {
            "room": [
              "Elevador"
            ],
            "equip": []
          },
          "confidence": "~",
          "note": "A fonte dá \"até 2 h\" como teto; 90 min é julgamento."
        }
      ]
    },
    "vet": {
      "rooms": [
        "Consultório",
        "Sala de cirurgia",
        "Sala de radiologia"
      ],
      "equipment": [
        "Ultrassom"
      ],
      "confidence": "~",
      "sources": [
        "cora-vet",
        "cfmv-1275",
        "crmves-org-br-1c420",
        "crmvrj-org-br-a630c"
      ],
      "note": "Um consultório faz consultas, exames básicos e vacinação. Ultrassom e raio-X são regulados e muitas vezes feitos por parceiros, então ficaram de fora.",
      "services": [
        {
          "id": "consult",
          "name": "Consulta",
          "minutes": 30,
          "uses": {
            "room": [
              "Consultório"
            ],
            "equip": []
          },
          "confidence": "~"
        },
        {
          "id": "vaccine",
          "name": "Vacinação",
          "minutes": 15,
          "uses": {
            "room": [
              "Consultório"
            ],
            "equip": []
          },
          "confidence": "~"
        },
        {
          "id": "surgery",
          "name": "Cirurgia",
          "minutes": 60,
          "uses": {
            "room": [
              "Sala de cirurgia"
            ],
            "equip": []
          },
          "confidence": "~",
          "note": "A sala é exigida pelo CFMV/CRMV; a duração varia muito (castração, cirurgia complexa), 60 min é só ponto de partida."
        },
        {
          "id": "ultrasound",
          "name": "Ultrassom",
          "minutes": 30,
          "uses": {
            "room": [
              "Consultório"
            ],
            "equip": [
              "Ultrassom"
            ]
          },
          "confidence": "~",
          "note": "Serviço real; duração e sala são julgamento."
        },
        {
          "id": "xray",
          "name": "Radiografia",
          "minutes": 20,
          "uses": {
            "room": [
              "Sala de radiologia"
            ],
            "equip": []
          },
          "confidence": "~",
          "note": "A sala de radiologia já representa o aparelho; por isso não há equipamento separado."
        }
      ],
      "kindConfidence": {
        "Sala de cirurgia": "✓",
        "Sala de radiologia": "✓",
        "Ultrassom": "✓"
      }
    },
    "other": {
      "rooms": [],
      "equipment": [],
      "confidence": "n/a",
      "sources": [],
      "note": "Sem sugestões: o gerente descreve o próprio negócio.",
      "services": []
    }
  }
};
