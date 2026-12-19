import { parseLivemarathonText } from "@/lib/parse-text";
import type { RaceSnapshot } from "@/lib/schema";

/**
 * Echte data, overgenomen van livemarathon.schaatsen.nl/baan/Breda op 19-12-2026
 * (Marathon Cup 8, Topdivisie Mannen): twee opeenvolgende standen, ronde 43 en 44.
 * Alleen bedoeld als demo; live data komt via de bron-adapter.
 */
const header = (lapsToGo: number, duur: string) => `Breda - Marathon Cup 8
— Topdivisie Mannen - Marathon Cup - 19-12-2026
Ronden te gaan ${lapsToGo} van 100. Duur: ${duur}`;

const RIDERS = `1\t1\tMelle Brouwer\tNext / Utibo
2\t2\tJan Hamers\tHamco
3\t3\tFred Schouwenaar\tWokke Vastgoed
4\t4\tChiel Smit\tEssent
5\t7\tBram Kras\tWokke Vastgoed
6\t9\tKlaas Poortinga\tHamco
7\t10\tTwan Berlijn\tWokke Vastgoed
8\t12\tDaan Gelling\tRoyal A-ware
9\t13\tJorrit Bergsma\tRoyal A-ware
10\t14\tJorian ten Cate\tMarathonteam Reggeborgh
11\t16\tJan-Willem Broos\tAW Groep / SKITS
12\t18\tAdne Koster\tNext / Utibo
13\t19\tDaan Berkhout\tHamco
14\t22\tWisse Slendebroek\tRoyal A-ware
15\t26\tBart Hoolwerf\tMarathonteam Reggeborgh
16\t28\tNino van Dijk\tDe Haan Westerhoff
17\t29\tJochem Posthumus\tNext / Utibo
18\t30\tHylke de Boer\tDe Haan Westerhoff
19\t31\tLars Woelders\tEssent
20\t33\tRuben Verkerk\tAW Groep / SKITS
21\t34\tRonald Haasjes\tOKAY / Interfarms
22\t35\tJoël Bom\tHamco
23\t38\tSimon de Smit\tAW Groep / SKITS
24\t40\tJoost de Jong\tA6.nl / KMC Powered by Team Frysk
25\t45\tHarm Visser\tEssent
26\t49\tHomme Jan de Groot\tA6.nl / KMC Powered by Team Frysk
27\t53\tJeroen Janissen\tEssent
28\t55\tLuke Kooij\tWokke Vastgoed
29\t56\tJoram Verkerk\tAW Groep / SKITS
30\t59\tMathijs van Zwieten\tOKAY / Interfarms
31\t60\tMatthé Pronk\tOKAY / Interfarms
32\t61\tMaikel Stam\tA6.nl / KMC Powered by Team Frysk
33\t65\tMarco van der Tuin\tKoopjesdrogisterij.nl Powered by Team Frysk
34\t66\tJordy Harink\tEssent
35\t72\tJelle Koeleman\tA6.nl / KMC Powered by Team Frysk
36\t80\tChristian Haasjes\tDe Haan Westerhoff
37\t81\tJoël Haasjes\tOKAY / Interfarms
38\t82\tSjoerd den Hertog\tRoyal A-ware
39\t87\tLuc ter Haar\tDe Haan Westerhoff
40\t88\tCrispijn Ariëns\tMarathonteam Reggeborgh
41\t181\tTimothy Loubineaud\tNovus
42\t182\tMathieu Belloir\t
43\t183\tGiovanni Trébouta\tA6.nl / KMC
44\t184\tValentin Thiebault\tMerito
45\t185\tGermain Deschamps\t`;

const STATS = (avg: string, laps: number) => `Gemiddelde ronde
Tijd: ${avg} 46,0km/u
Ronden: ${laps}
Snelste ronde
Tijd: 27.499 52,4km/u
Rijder: 053 Jeroen Janissen
Ronde: 32
Aantal rijders
Gestart: 45
Actief: 45`;

const LAP43 = `1 82 Sjoerd den Hertog 43 22:27.182 29.356
2 87 Luc ter Haar 43 22:27.276 0.094 29.360
3 34 Ronald Haasjes 43 22:27.366 0.184 29.350
4 31 Lars Woelders 43 22:27.455 0.273 29.711
5 12 Daan Gelling 43 22:29.203 2.021 1.748 27.564
6 88 Crispijn Ariëns 43 22:30.514 3.332 1.311 29.720
7 33 Ruben Verkerk 43 22:30.612 3.430 29.719
8 29 Jochem Posthumus 43 22:30.720 3.538 29.704
9 45 Harm Visser 43 22:30.803 3.621 29.686
10 35 Joël Bom 43 22:30.897 3.715 29.685
11 18 Adne Koster 43 22:31.013 3.831 29.659
12 26 Bart Hoolwerf 43 22:31.126 3.944 29.644
13 49 Homme Jan de Groot 43 22:31.221 4.039 29.441
14 80 Christian Haasjes 43 22:31.387 4.205 29.368
15 81 Joël Haasjes 43 22:31.505 4.323 29.214
16 22 Wisse Slendebroek 42 22:02.993 1 rnd 31.867
17 72 Jelle Koeleman 42 22:03.091 1 rnd 31.859
18 53 Jeroen Janissen 42 22:03.194 1 rnd 31.411
19 56 Joram Verkerk 42 22:03.320 1 rnd 31.394
20 181 Timothy Loubineaud 42 22:03.440 1 rnd 31.341
21 28 Nino van Dijk 42 22:03.548 1 rnd 31.357
22 7 Bram Kras 42 22:03.671 1 rnd 31.325
23 10 Twan Berlijn 42 22:03.774 1 rnd 30.851
24 66 Jordy Harink 42 22:03.845 1 rnd 30.512
25 183 Giovanni Trébouta 42 22:03.879 1 rnd 31.428
26 61 Maikel Stam 42 22:03.920 1 rnd 30.339
27 19 Daan Berkhout 42 22:04.002 1 rnd 30.946
28 13 Jorrit Bergsma 42 22:04.033 1 rnd 31.474
29 14 Jorian ten Cate 42 22:04.129 1 rnd 31.491
30 2 Jan Hamers 42 22:04.233 1 rnd 31.483
31 38 Simon de Smit 42 22:04.319 1 rnd 31.456
32 40 Joost de Jong 42 22:04.404 1 rnd 31.443
33 16 Jan-Willem Broos 42 22:04.484 1 rnd 31.374
34 65 Marco van der Tuin 42 22:04.569 1 rnd 31.323
35 185 Germain Deschamps 42 22:04.642 1 rnd 30.783
36 60 Matthé Pronk 42 22:04.733 1 rnd 31.284
37 3 Fred Schouwenaar 42 22:04.802 1 rnd 30.865
38 9 Klaas Poortinga 42 22:04.905 1 rnd 30.809
39 55 Luke Kooij 42 22:04.907 1 rnd 31.352
40 184 Valentin Thiebault 42 22:05.035 1 rnd 31.364
41 182 Mathieu Belloir 42 22:05.187 1 rnd 31.415
42 4 Chiel Smit 42 22:05.290 1 rnd 31.117
43 59 Mathijs van Zwieten 37 19:42.203 6 rnd 36.905
44 1 Melle Brouwer 36 19:00.301 7 rnd 32.667
45 30 Hylke de Boer 35 18:46.440 8 rnd 35.042`;

const LAP44 = `1 31 Lars Woelders 44 22:57.134 29.679
2 82 Sjoerd den Hertog 44 22:57.228 0.094 30.046
3 87 Luc ter Haar 44 22:57.312 0.178 30.036
4 34 Ronald Haasjes 44 22:57.396 0.262 30.030
5 12 Daan Gelling 44 22:57.479 0.345 28.276
6 45 Harm Visser 44 22:59.684 2.550 2.205 28.881
7 26 Bart Hoolwerf 44 23:00.395 3.261 29.269
8 80 Christian Haasjes 44 23:00.494 3.360 29.107
9 88 Crispijn Ariëns 44 23:00.677 3.543 30.163
10 81 Joël Haasjes 44 23:00.731 3.597 29.226
11 33 Ruben Verkerk 44 23:00.791 3.657 30.179
12 49 Homme Jan de Groot 44 23:00.834 3.700 29.613
13 29 Jochem Posthumus 44 23:00.863 3.729 30.143
14 35 Joël Bom 44 23:00.985 3.851 30.088
15 18 Adne Koster 44 23:01.076 3.942 30.063
16 181 Timothy Loubineaud 44 23:01.732 4.598 28.874
17 7 Bram Kras 44 23:01.874 4.740 28.878
18 53 Jeroen Janissen 44 23:01.949 4.815 29.405
19 183 Giovanni Trébouta 44 23:02.055 4.921 28.903
20 28 Nino van Dijk 44 23:02.120 4.986 29.365
21 56 Joram Verkerk 44 23:02.211 5.077 29.551
22 66 Jordy Harink 44 23:02.339 5.205 29.102
23 10 Twan Berlijn 44 23:02.458 5.324 29.386
24 61 Maikel Stam 44 23:02.564 5.430 29.260
25 19 Daan Berkhout 44 23:02.687 5.553 29.284
26 13 Jorrit Bergsma 44 23:02.837 5.703 29.103
27 14 Jorian ten Cate 44 23:02.931 5.797 29.110
28 22 Wisse Slendebroek 44 23:03.095 5.961 29.117
29 2 Jan Hamers 44 23:03.224 6.090 29.131
30 38 Simon de Smit 44 23:03.308 6.174 29.128
31 40 Joost de Jong 44 23:03.435 6.301 29.161
32 16 Jan-Willem Broos 44 23:03.615 6.481 29.222
33 65 Marco van der Tuin 44 23:03.749 6.615 29.256
34 185 Germain Deschamps 44 23:03.847 6.713 29.274
35 60 Matthé Pronk 44 23:03.934 6.800 29.263
36 72 Jelle Koeleman 44 23:03.987 6.853 31.530
37 9 Klaas Poortinga 44 23:04.151 7.017 29.356
38 3 Fred Schouwenaar 44 23:04.247 7.113 29.378
39 55 Luke Kooij 44 23:04.389 7.255 29.405
40 184 Valentin Thiebault 44 23:04.571 7.437 29.462
41 182 Mathieu Belloir 44 23:04.719 7.585 29.472
42 4 Chiel Smit 44 23:04.812 7.678 29.487
43 59 Mathijs van Zwieten 37 19:42.203 7 rnd 36.905
44 1 Melle Brouwer 36 19:00.301 8 rnd 32.667
45 30 Hylke de Boer 35 18:46.440 9 rnd 35.042`;

function make(text: string, at: string): RaceSnapshot {
  const s = parseLivemarathonText(text, "Breda");
  return { ...s, source: "demo", capturedAt: at };
}

export const BREDA_DEMO: RaceSnapshot[] = [
  make(`${header(57, "22:31")}\n${LAP43}\n${RIDERS}\n${STATS("31.329", 43)}`, "2026-12-19T19:40:00.000Z"),
  make(`${header(56, "23:06")}\n${LAP44}\n${RIDERS}\n${STATS("31.298", 44)}`, "2026-12-19T19:40:35.000Z"),
];
