// Los PDF de ../Datos con un nombre legible. Si agregás uno nuevo a la carpeta,
// se indexa igual y toma su nombre de archivo como título.
export const DOCUMENTOS = [
  { patron: /397-10.*p1/i, id: "plan-2010-parte-1", titulo: "Plan de estudios, parte 1", norma: "Res. CS N° 397-10", resumen: "Fundamentos, perfil, ingreso, organización por áreas y correlatividades." },
  { patron: /397-10.*p2/i, id: "plan-2010-parte-2", titulo: "Plan de estudios, parte 2", norma: "Res. CS N° 397-10", resumen: "Contenidos mínimos de cada materia, optativas y régimen de correlatividades." },
  { patron: /329-25/i, id: "reglamento-academico-2025", titulo: "Reglamento académico", norma: "Res. CD-FCyT N° 329-25", resumen: "Regularidad, exámenes, equivalencias, ingreso y calificaciones." },
  { patron: /3692-21/i, id: "validez-nacional-2021", titulo: "Validez nacional del título, 2021", norma: "Res. ME N° 3692-21", resumen: "Reconocimiento oficial, alcances del título y tabla de materias." },
  { patron: /1871-14/i, id: "validez-nacional-2014", titulo: "Validez nacional del título, 2014", norma: "Res. ME N° 1871-14", resumen: "Primer reconocimiento oficial, con la descripción de cada materia." },
  { patron: /002-26/i, id: "plan-de-gestion-2026", titulo: "Plan de gestión 2026 a 2029", norma: "Res. CD-FCyT N° 002-26", resumen: "Programas y proyectos de la facultad para los próximos años." },
];
