/**
 * Etiquetas de cocina de un restaurante (recomendador de locales, fase 1).
 * Catálogo fijo: la clave es lo que se guarda; `nombre` es lo que lee el
 * cliente y `sinonimos` amplía lo que el recomendador reconoce (platos y
 * palabras típicas). Una etiqueta nueva es una entrada de este objeto.
 */
export const COCINAS = Object.freeze({
  mariscos: { nombre: 'Mariscos', sinonimos: ['ceviche', 'encebollado', 'camaron', 'pescado', 'concha', 'langostino', 'cangrejo', 'marisco'] },
  comida_tipica: { nombre: 'Comida típica', sinonimos: ['seco', 'bandeja', 'menestra', 'locro', 'fritada', 'hornado', 'encocado', 'tipica', 'ecuatoriana'] },
  parrilla: { nombre: 'Parrilla', sinonimos: ['asado', 'carne', 'churrasco', 'parrillada', 'bbq', 'brasa', 'costilla'] },
  pollo: { nombre: 'Pollo', sinonimos: ['pollo', 'broaster', 'alitas', 'frito', 'brasa'] },
  pizza: { nombre: 'Pizza', sinonimos: ['pizza', 'pizzeria', 'lasana', 'pasta', 'italiana'] },
  hamburguesas: { nombre: 'Hamburguesas', sinonimos: ['hamburguesa', 'burger', 'hotdog', 'papas'] },
  comida_rapida: { nombre: 'Comida rápida', sinonimos: ['rapida', 'sanduche', 'sandwich', 'hot dog', 'salchipapa', 'snack'] },
  cafeteria: { nombre: 'Cafetería', sinonimos: ['cafe', 'capuchino', 'espresso', 'latte', 'desayuno', 'croissant'] },
  postres: { nombre: 'Postres', sinonimos: ['postre', 'torta', 'helado', 'flan', 'pastel', 'brownie', 'dulce'] },
  vegetariana: { nombre: 'Vegetariana', sinonimos: ['vegetariano', 'vegano', 'vegana', 'ensalada', 'saludable', 'verde'] },
  internacional: { nombre: 'Internacional', sinonimos: ['sushi', 'chifa', 'mexicana', 'taco', 'china', 'japonesa', 'peruana'] },
  bebidas: { nombre: 'Bebidas', sinonimos: ['jugo', 'batido', 'refresco', 'smoothie', 'limonada', 'cerveza', 'cocktail'] }
});

/** Claves válidas, en el orden del catálogo. */
export const CLAVES_COCINA = Object.freeze(Object.keys(COCINAS));

/** Máximo de etiquetas por restaurante. */
export const MAX_ETIQUETAS_COCINA = 5;

/** Minúsculas, sin tildes ni signos y con espacios simples: "Camarón" → "camaron". */
export const normalizar = (texto) =>
  String(texto ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9ñ\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
