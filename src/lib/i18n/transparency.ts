// Public page /transparence: how the platform uses AI and student data.
// Keep it true to the code: every claim here is enforced somewhere (see CLAUDE.md).

export type Section = { title: string; points: string[] };
export type Transparency = {
  title: string;
  intro: string;
  updated: string;
  sections: Section[];
  sources: string;
  code: string;
  back: string;
};

const fr: Transparency = {
  title: "Comment Exit Ticket utilise l'IA et les données des élèves",
  intro:
    "Exit Ticket aide l'enseignant·e à vérifier en fin de cours ce qui a été compris, puis à proposer à chaque élève l'entraînement dont il a besoin. Cette page dit exactement ce que fait l'IA, ce qu'elle ne fait pas, et ce que deviennent les données.",
  updated: "Mise à jour : décembre 2026",
  sections: [
    {
      title: "Ce que fait l'IA",
      points: [
        "Elle rédige le quiz de fin de cours à partir des diapositives de l'enseignant·e : objectifs, questions, et la liste des erreurs typiques que chaque mauvaise réponse révèle. Un second passage vérifie chaque question ; une question refusée est réécrite ou retirée. L'enseignant·e peut modifier ou supprimer n'importe quelle question.",
        "Elle peut reprendre de bonnes questions des quiz précédents sur les mêmes diapositives (banque de questions). Elle voit alors ces questions et leur taux de réussite global, jamais une réponse ni un nom d'élève. Une classe ne retrouve jamais une question qu'elle a déjà eue dans l'année.",
        "À la demande de l'enseignant·e, elle résume ce qu'elle comprend de ses diapositives, pour qu'il ou elle puisse le vérifier.",
        "Elle corrige les réponses écrites courtes à partir d'un barème rédigé avec le quiz ; l'enseignant·e peut confirmer ou changer chaque note.",
        "Elle rédige des exercices ciblés pour les groupes d'élèves qui ont fait la même erreur, relus par un second passage.",
        "Elle propose à l'enseignant·e une ouverture pour le cours suivant, à partir des résultats de la classe (sans aucun nom).",
        "Quand un élève échoue deux fois à la vérification qui suit l'exercice, elle résume ses réponses pour préparer un entretien. Ce résumé n'est visible que par l'adulte et ne contient pas le nom de l'élève.",
      ],
    },
    {
      title: "Ce que l'IA ne fait jamais",
      points: [
        "Les élèves ne dialoguent jamais avec une IA. Tout ce qu'ils lisent (questions, exercices, explications) a été écrit avant d'arriver sur leur écran.",
        "L'IA ne reçoit jamais le nom d'un élève : seulement un identifiant sans signification.",
        "L'IA ne décide de rien concernant un élève. La correction des QCM, le niveau sur le quiz, les groupes d'exercices et la liste des élèves que la spécialiste de l'apprentissage devrait voir sont calculés par des règles écrites dans le code.",
        "Rien ne va dans le bulletin : c'est un outil formatif.",
        "Aucun classement ni aucune comparaison entre élèves n'apparaît sur les écrans des élèves.",
      ],
    },
    {
      title: "Les données conservées",
      points: [
        "Pour chaque élève : son prénom, l'initiale de son nom et un code de connexion personnel. Pas d'adresse e-mail, pas de date de naissance.",
        "Ses réponses aux quiz et aux exercices, ses résultats et les vérifications qui suivent les exercices.",
        "Si nécessaire, des notes de suivi et des aménagements (temps supplémentaire, lecture à voix haute) saisis par l'enseignant·e ou la spécialiste. Ces informations ne sont jamais envoyées à l'IA.",
        "Les avis de l'enseignant·e sur ce que l'IA a écrit (une question, un exercice ou un bilan jugé bon ou problématique, avec une raison) et ses modifications de questions. Ils servent à mesurer la qualité de l'IA, ne sont jamais envoyés à l'IA et ne contiennent aucune donnée d'élève.",
        "Pour les adultes : nom et adresse e-mail. Les comptes se créent uniquement sur invitation.",
        "Pour empêcher qu'on devine un code de connexion, chaque essai de connexion élève erroné est compté pendant 24 heures, avec le code de classe et une empreinte chiffrée de l'adresse IP (pas l'adresse elle-même), puis effacé.",
      ],
    },
    {
      title: "Qui voit quoi",
      points: [
        "Un élève ne voit que son propre travail.",
        "Un·e enseignant·e ne voit que ses classes.",
        "La spécialiste de l'apprentissage ne voit que les classes qu'un·e enseignant·e a choisi de partager avec elle, et chaque consultation d'un dossier d'élève est enregistrée.",
        "Ces règles sont appliquées par la base de données elle-même (sécurité au niveau des lignes), pas seulement par l'affichage.",
      ],
    },
    {
      title: "Où vont les données",
      points: [
        "La base de données est hébergée par Supabase aux États-Unis (Ohio) ; l'application par Vercel, aux États-Unis.",
        "L'IA est fournie par Anthropic (modèles Claude), appelée uniquement depuis le serveur. Selon les conditions d'Anthropic pour son API, les échanges sont supprimés de ses serveurs sous 30 jours et ne servent pas à entraîner ses modèles.",
      ],
    },
    {
      title: "Imports depuis Google (facultatifs)",
      points: [
        "L'enseignant·e peut importer un diaporama depuis Google Slides au lieu de déposer un fichier. L'accès demandé à Google ne porte que sur le fichier choisi (autorisation « drive.file »), sert à cet import et n'est pas conservé. Le diaporama est copié en PDF, avec les notes de l'orateur et les liens des vidéos, comme un fichier déposé.",
        "Les vidéos ne sont ni regardées ni transcrites. Pour une vidéo YouTube ou Vimeo, seul son lien est envoyé au site de la vidéo, pour en connaître le titre.",
        "Si l'établissement l'autorise, l'enseignant·e peut reprendre la liste d'une classe Google Classroom. Seuls le prénom et l'initiale du nom sont repris, aucune adresse e-mail n'est demandée à Google, la liste passe par le navigateur de l'enseignant·e qui la vérifie avant l'ajout, et l'accès n'est pas conservé.",
      ],
    },
    {
      title: "Combien de temps",
      points: [
        "Supprimer un élève ou une classe efface immédiatement toutes ses données, y compris son compte de connexion.",
        "En fin d'année, l'enseignant·e clôture l'année : tous les élèves et toutes leurs données sont supprimés. Restent les quiz eux-mêmes (pour l'année suivante) et, pour chaque quiz, des statistiques de classe (nombres et moyennes) qui ne permettent d'identifier aucun élève.",
      ],
    },
  ],
  sources: "Sources sur les pratiques d'Anthropic :",
  code: "Le code de la plateforme est public :",
  back: "Accueil",
};

const en: Transparency = {
  title: "How Exit Ticket uses AI and student data",
  intro:
    "Exit Ticket helps teachers check at the end of a lesson what was understood, then give each student the practice they need. This page says exactly what the AI does, what it does not do, and what happens to the data.",
  updated: "Updated December 2026",
  sections: [
    {
      title: "What the AI does",
      points: [
        "It writes the end-of-lesson quiz from the teacher's slides: objectives, questions, and the list of typical errors each wrong answer reveals. A second pass checks every question; a rejected question is rewritten or removed. The teacher can edit or delete any question.",
        "It may reuse good questions from earlier quizzes on the same slides (question bank). It then sees those questions and their overall success rate, never a student's answer or name. A class never gets a question it already had that year.",
        "On request, it summarises what it understands of the teacher's slides, so the teacher can check it.",
        "It marks short written answers against a rubric written with the quiz; the teacher can confirm or change each grade.",
        "It writes targeted practice for groups of students who made the same error, reviewed by a second pass.",
        "It suggests to the teacher how to open the next lesson, from the class's results (no names).",
        "When a student fails the check that follows practice twice, it summarises their answers to prepare a one-to-one talk. Only adults see this summary, and it does not contain the student's name.",
      ],
    },
    {
      title: "What the AI never does",
      points: [
        "Students never talk with an AI. Everything they read (questions, practice, explanations) was written before it reached their screen.",
        "The AI never receives a student's name, only a meaningless identifier.",
        "The AI decides nothing about a student. Multiple-choice marking, the level on the quiz, practice groups and the list of students the learning specialist should see are computed by rules written in code.",
        "Nothing goes into the report card: this is a formative tool.",
        "No ranking or comparison between students appears on students' screens.",
      ],
    },
    {
      title: "Data kept",
      points: [
        "For each student: first name, last initial and a personal login code. No email address, no date of birth.",
        "Their answers to quizzes and practice, their results and the checks that follow practice.",
        "Where needed, follow-up notes and accommodations (extra time, read-aloud) entered by the teacher or the specialist. This information is never sent to the AI.",
        "The teacher's verdicts on what the AI wrote (a question, practice set or brief marked good or as a problem, with a reason) and their edits to questions. They measure the AI's quality, are never sent to the AI and contain no student data.",
        "For adults: name and email address. Accounts are created by invitation only.",
        "To stop anyone guessing a login code, each failed student sign-in is counted for 24 hours, with the class code and a keyed hash of the IP address (not the address itself), then erased.",
      ],
    },
    {
      title: "Who sees what",
      points: [
        "A student sees only their own work.",
        "A teacher sees only their own classes.",
        "The learning specialist sees only the classes a teacher has chosen to share with them, and every time they open a student's record it is logged.",
        "These rules are enforced by the database itself (row-level security), not just by what the screens show.",
      ],
    },
    {
      title: "Where the data goes",
      points: [
        "The database is hosted by Supabase in the United States (Ohio); the application by Vercel, in the United States.",
        "The AI is provided by Anthropic (Claude models) and called only from the server. Under Anthropic's API terms, inputs and outputs are deleted from its servers within 30 days and are not used to train its models.",
      ],
    },
    {
      title: "Imports from Google (optional)",
      points: [
        "Teachers can import a deck from Google Slides instead of uploading a file. The access asked of Google covers only the chosen file (the “drive.file” permission), is used for that import and is not kept. The deck is copied as a PDF, with speaker notes and video links, like an uploaded file.",
        "Videos are neither watched nor transcribed. For a YouTube or Vimeo video, only its link is sent to the video site, to get its title.",
        "If the school allows it, teachers can bring in a Google Classroom class list. Only first names and last initials are kept, no email address is requested from Google, the list goes through the teacher's browser for them to check before adding, and access is not kept.",
      ],
    },
    {
      title: "How long",
      points: [
        "Deleting a student or a class immediately erases all of their data, including their login account.",
        "At the end of the year, the teacher closes the year: all students and all their data are deleted. What remains is the quizzes themselves (for next year) and, for each quiz, class statistics (counts and averages) that cannot identify any student.",
      ],
    },
  ],
  sources: "Sources on Anthropic's practices:",
  code: "The platform's code is public:",
  back: "Home",
};

const es: Transparency = {
  title: "Cómo usa Exit Ticket la IA y los datos de los alumnos",
  intro:
    "Exit Ticket ayuda al docente a comprobar al final de la clase qué se ha entendido y a dar a cada alumno la práctica que necesita. Esta página explica exactamente qué hace la IA, qué no hace y qué ocurre con los datos.",
  updated: "Actualizado en diciembre de 2026",
  sections: [
    {
      title: "Lo que hace la IA",
      points: [
        "Redacta el quiz de final de clase a partir de las diapositivas del docente: objetivos, preguntas y la lista de errores típicos que revela cada respuesta incorrecta. Una segunda pasada revisa cada pregunta; una pregunta rechazada se reescribe o se retira. El docente puede modificar o eliminar cualquier pregunta.",
        "Puede reutilizar buenas preguntas de cuestionarios anteriores sobre las mismas diapositivas (banco de preguntas). Ve entonces esas preguntas y su porcentaje global de aciertos, nunca una respuesta ni el nombre de un alumno. Una clase nunca recibe una pregunta que ya tuvo ese año.",
        "A petición del docente, resume lo que entiende de sus diapositivas para que pueda comprobarlo.",
        "Corrige las respuestas escritas breves según una rúbrica redactada con el quiz; el docente puede confirmar o cambiar cada nota.",
        "Redacta ejercicios específicos para los grupos de alumnos que cometieron el mismo error, revisados por una segunda pasada.",
        "Propone al docente cómo empezar la clase siguiente, a partir de los resultados del grupo (sin ningún nombre).",
        "Cuando un alumno falla dos veces la comprobación que sigue al ejercicio, resume sus respuestas para preparar una entrevista. Solo los adultos ven este resumen, que no contiene el nombre del alumno.",
      ],
    },
    {
      title: "Lo que la IA nunca hace",
      points: [
        "Los alumnos nunca dialogan con una IA. Todo lo que leen (preguntas, ejercicios, explicaciones) se escribió antes de llegar a su pantalla.",
        "La IA nunca recibe el nombre de un alumno, solo un identificador sin significado.",
        "La IA no decide nada sobre un alumno. La corrección de las preguntas de opción múltiple, el nivel en el quiz, los grupos de ejercicios y la lista de alumnos que la especialista de aprendizaje debería ver se calculan con reglas escritas en el código.",
        "Nada va al boletín de notas: es una herramienta formativa.",
        "En las pantallas de los alumnos no aparece ninguna clasificación ni comparación entre alumnos.",
      ],
    },
    {
      title: "Datos conservados",
      points: [
        "De cada alumno: su nombre, la inicial de su apellido y un código de acceso personal. Ni correo electrónico ni fecha de nacimiento.",
        "Sus respuestas a quiz y ejercicios, sus resultados y las comprobaciones que siguen a los ejercicios.",
        "Si hace falta, notas de seguimiento y adaptaciones (tiempo adicional, lectura en voz alta) introducidas por el docente o la especialista. Esta información nunca se envía a la IA.",
        "Las opiniones del docente sobre lo que escribió la IA (una pregunta, un ejercicio o un resumen marcado como bien o con un problema, con un motivo) y sus cambios en las preguntas. Sirven para medir la calidad de la IA, nunca se envían a la IA y no contienen datos de alumnos.",
        "De los adultos: nombre y correo electrónico. Las cuentas se crean solo por invitación.",
        "Para impedir que alguien adivine un código de acceso, cada intento fallido de acceso de un alumno se cuenta durante 24 horas, con el código de clase y una huella cifrada de la dirección IP (no la dirección misma), y luego se borra.",
      ],
    },
    {
      title: "Quién ve qué",
      points: [
        "Un alumno solo ve su propio trabajo.",
        "Un docente solo ve sus clases.",
        "La especialista de aprendizaje solo ve las clases que un docente ha decidido compartir con ella, y cada consulta del expediente de un alumno queda registrada.",
        "Estas reglas las aplica la propia base de datos (seguridad a nivel de fila), no solo lo que muestran las pantallas.",
      ],
    },
    {
      title: "Adónde van los datos",
      points: [
        "La base de datos está alojada por Supabase en Estados Unidos (Ohio); la aplicación, por Vercel, en Estados Unidos.",
        "La IA la proporciona Anthropic (modelos Claude) y solo se llama desde el servidor. Según las condiciones de la API de Anthropic, los intercambios se eliminan de sus servidores en un plazo de 30 días y no se usan para entrenar sus modelos.",
      ],
    },
    {
      title: "Importaciones desde Google (opcionales)",
      points: [
        "El docente puede importar una presentación desde Google Slides en lugar de subir un archivo. El acceso solicitado a Google solo abarca el archivo elegido (el permiso «drive.file»), sirve para esa importación y no se conserva. La presentación se copia en PDF, con las notas del orador y los enlaces de los vídeos, como un archivo subido.",
        "Los vídeos no se ven ni se transcriben. Para un vídeo de YouTube o Vimeo, solo se envía su enlace al sitio del vídeo, para conocer su título.",
        "Si el centro lo autoriza, el docente puede traer la lista de una clase de Google Classroom. Solo se conservan el nombre y la inicial del apellido, no se pide ninguna dirección de correo a Google, la lista pasa por el navegador del docente, que la revisa antes de añadirla, y el acceso no se conserva.",
      ],
    },
    {
      title: "Durante cuánto tiempo",
      points: [
        "Eliminar a un alumno o una clase borra de inmediato todos sus datos, incluida su cuenta de acceso.",
        "Al final del curso, el docente cierra el año: se eliminan todos los alumnos y todos sus datos. Se conservan los quiz (para el curso siguiente) y, para cada quiz, estadísticas del grupo (recuentos y medias) que no permiten identificar a ningún alumno.",
      ],
    },
  ],
  sources: "Fuentes sobre las prácticas de Anthropic:",
  code: "El código de la plataforma es público:",
  back: "Inicio",
};

export const TRANSPARENCY = { fr, en, es } as const;
export const ANTHROPIC_SOURCES = [
  { label: "Anthropic Privacy Center: data retention", href: "https://privacy.claude.com/en/articles/7996866-how-long-do-you-store-my-organization-s-data" },
  { label: "Anthropic Privacy Center: model training", href: "https://privacy.claude.com/en/articles/7996868-is-my-data-used-for-model-training" },
];
export const REPO_URL = "https://github.com/jpc-1988/exit-ticket-platform";
