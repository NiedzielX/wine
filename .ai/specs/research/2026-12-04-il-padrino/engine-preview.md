# Podgląd propozycji silnika dla Il Padrino (2026-12-04, odświeżony 2026-12-05)

Szkice profili z importu (`draftDishProfile`, `draftWineProfile` z nazwą i regionem wina) i `pairingScore`, top 3 wina na danie, przed jakąkolwiek decyzją sommeliera. To nie są pary sommeliera: etykietę „Para sommeliera” daje dopiero zatwierdzenie w panelu (AGENTS.md §7).

Od 2026-12-05 (spec `2026-12-05-wine-draft-profiles`) reguły szkicu znają szczepy włoskie i hiszpańskie, kupaże i szampany: żadne z 19 win nie ma już profilu domyślnego, a identyczne profile mają tylko dwa Prosecco z Glery. Remisy w wyniku, które zostały (np. trzy szampany Mumm do burraty), wynikają z punktacji: przy tych daniach reguły nie patrzą na słodycz ani owocowość. Kolejność ustalają pary sommeliera.

Poprzednia wersja (2026-12-04, 16 z 19 win z profilem domyślnym): historia gita tego pliku.

```
errors 0 warnings translation_empty,vintage_missing,grape_missing
Starters Bruschetta                         dairy     none     | Cordon Rouge 94 | Ice Extra 94 | Rose 94
Starters Tartare Di Manzo                   beef      raw      | Chianti Classico 90 | Cordon Rouge 85 | Ice Extra 85
Starters Burrata                            dairy     roasted  | Cordon Rouge 96 | Ice Extra 96 | Rose 96
Starters Carpaccio                          beef      raw      | Cordon Rouge 87 | Ice Extra 87 | Rose 87
Starters Mule                               shellfish none     | Lugana Novacorte 89 | Pecorino Terre d'Abruzzo 89 | Cordon Rouge 88
Starters Scampi                             shellfish none     | Prosecco 90 | Prosecco Premium DOC 90 | Lugana Novacorte 89
Starters Tagliere Di Formaggi E Salumi      pork      cured    | Cordon Rouge 88 | Ice Extra 88 | Rose 88
Starters Di Pomodori                        dairy     none     | Cordon Rouge 96 | Ice Extra 96 | Rose 96
Starters Di Boletus                         mushroom  none     | Lugana Novacorte 87 | Pecorino Terre d'Abruzzo 87 | Cordon Rouge 86
Starters Di Pesce                           shellfish none     | Cordon Rouge 82 | Ice Extra 82 | Il Padrino Edizione Limitata Bianco 82
Starters Gederulle                          dairy     roasted  | Cordon Rouge 94 | Ice Extra 94 | Rose 94
Starters Pollo                              pork      grilled  | Manzanos Crianza 82 | Il Padrino Edizione Limitata Rosso 78 | Toscana Rosso 78
Starters Gamberi                            shellfish braised  | Cordon Rouge 85 | Ice Extra 85 | Il Padrino Edizione Limitata Bianco 85
Mains    Aglio E Olio                       vegetable none     | Lugana Novacorte 79 | Pecorino Terre d'Abruzzo 79 | Toscana Bianco 79
Mains    Cacio E Pepe                       dairy     none     | Cordon Rouge 91 | Ice Extra 91 | Rose 91
Mains    Carbonara                          pork      cured    | Cordon Rouge 83 | Ice Extra 83 | Rose 83
Mains    Bolognese Ragu                     beef      braised  | Bourbon Cabernet Sauvignon 84 | Il Padrino Edizione Limitata Rosso 84 | Manzanos Crianza 84
Mains    Lasagne                            dairy     baked    | Cordon Rouge 93 | Ice Extra 93 | Rose 93
Mains    Pappardelle Pollo                  poultry   none     | Lugana Novacorte 85 | Pecorino Terre d'Abruzzo 85 | Cordon Rouge 84
Mains    Gnocchi                            poultry   none     | Cordon Rouge 85 | Ice Extra 85 | Rose 85
Mains    Tagliolini Cozze                   shellfish none     | Lugana Novacorte 89 | Pecorino Terre d'Abruzzo 89 | Cordon Rouge 88
Mains    Pistacchio                         dairy     none     | Cordon Rouge 94 | Ice Extra 94 | Rose 94
Mains    Risotto Boletus                    pork      braised  | Il Padrino Edizione Limitata Rosso 75 | Manzanos Crianza 75 | Pumo Primitivo di Manduria 75
Mains    Pappardelle Boletus                pork      cured    | Cordon Rouge 93 | Ice Extra 93 | Rose 93
Mains    Ravioli Tartufo                    mushroom  none     | Cordon Rouge 93 | Ice Extra 93 | Rose 93
Mains    Nero                               shellfish raw      | Prosecco 90 | Prosecco Premium DOC 90 | Il Padrino Edizione Limitata Bianco 85
Mains    Pappardelle Al Tartufo             beef      none     | Bourbon Cabernet Sauvignon 89 | Chianti Classico 87 | Lugana Novacorte 85
Mains    Filetto Di Pollo                   poultry   none     | Chianti Classico 76 | Cordon Rouge 76 | Ice Extra 76
Mains    Guance Di Manzo                    beef      braised  | Bourbon Cabernet Sauvignon 86 | Il Padrino Edizione Limitata Rosso 79 | Manzanos Crianza 79
Mains    Scorfano                           fish      seared   | Cordon Rouge 90 | Ice Extra 90 | Rose 90
Mains    Manzo                              beef      grilled  | Bourbon Cabernet Sauvignon 85 | Manzanos Crianza 85 | Il Padrino Edizione Limitata Rosso 81
Mains    Margherita                         dairy     none     | Cordon Rouge 88 | Ice Extra 88 | Rose 88
Mains    Capricciosa                        pork      none     | Chianti Classico 78 | Cordon Rouge 78 | Ice Extra 78
Mains    Spinaci                            dairy     none     | Cordon Rouge 93 | Ice Extra 93 | Rose 93
Mains    Barbabietola                       dairy     roasted  | Cordon Rouge 96 | Ice Extra 96 | Rose 96
Mains    Quattro Formaggi                   mushroom  none     | Cordon Rouge 85 | Ice Extra 85 | Rose 85
Mains    Salame                             pork      none     | Traminer Aromatico 85 | Cordon Rouge 78 | Ice Extra 78
Mains    Nduja                              pork      braised  | Il Padrino Edizione Limitata Rosso 81 | Manzanos Crianza 81 | Toscana Rosso 81
Mains    Pepperoni                          pork      none     | Traminer Aromatico 83 | Cordon Rouge 76 | Ice Extra 76
Mains    Crudo                              pork      raw      | Cordon Rouge 85 | Ice Extra 85 | Rose 85
Mains    Macellaio                          pork      none     | Cordon Rouge 85 | Ice Extra 85 | Rose 85
Mains    Calzone                            pork      baked    | Chianti Classico 78 | Cordon Rouge 78 | Ice Extra 78
Mains    Boletus                            pork      none     | Lugana Novacorte 87 | Pecorino Terre d'Abruzzo 87 | Cordon Rouge 86
Desserts Gelato Italiano                    dessert   none     | Ice Extra 77 | Traminer Aromatico 56 | Lugana Novacorte 54
Desserts Fondente Al Cioccolato             dessert   none     | Ice Extra 69 | Traminer Aromatico 52 | Cordon Rouge 45
Desserts Tiramisu                           dessert   none     | Ice Extra 77 | Traminer Aromatico 56 | Lugana Novacorte 54
Desserts Cannolo                            dessert   none     | Ice Extra 77 | Traminer Aromatico 56 | Lugana Novacorte 54
Starters Goose Broth                        poultry   none     | Chianti Classico 84 | Cordon Rouge 81 | Ice Extra 81
Mains    Goose Pierogi                      poultry   fried    | Lugana Novacorte 87 | Pecorino Terre d'Abruzzo 87 | Cordon Rouge 86
Mains    Potato Dumpling With Pulled Goose  poultry   none     | Lugana Novacorte 87 | Pecorino Terre d'Abruzzo 87 | Cordon Rouge 86
Mains    Goose Pizza                        poultry   none     | Chianti Classico 84 | Cordon Rouge 81 | Ice Extra 81
proteins {"dairy":10,"beef":6,"shellfish":6,"pork":13,"mushroom":3,"vegetable":1,"poultry":7,"fish":1,"dessert":4}
wine profiles (b = body, a = acidity, t = tannin, ar = aromatic):
  Prosecco Premium DOC                 Glera                          {"b":1,"a":3,"t":0,"ar":4}
  Prosecco                             Glera                          {"b":1,"a":3,"t":0,"ar":4}
  Cordon Rouge                                                        {"b":3,"a":4,"t":0,"ar":2}
  Ice Extra                                                           {"b":3,"a":4,"t":0,"ar":3}
  Rose                                                                {"b":3,"a":4,"t":0,"ar":3}
  Il Padrino Edizione Limitata Bianco  Vermentino                     {"b":2,"a":4,"t":0,"ar":3}
  Pecorino Terre d'Abruzzo             Pecorino                       {"b":3,"a":4,"t":0,"ar":2}
  Traminer Aromatico                   Traminer Aromatico             {"b":3,"a":2,"t":0,"ar":5}
  Manzanos Blanco                      Viura/Chardonnay               {"b":2,"a":3,"t":0,"ar":2}
  Sauvignon Blanc                      Sauvignon Blanc                {"b":2,"a":5,"t":0,"ar":4}
  Lugana Novacorte                     Trebbiano di Lugana            {"b":3,"a":4,"t":0,"ar":3}
  Toscana Bianco                       Viognier/Vermentino            {"b":3,"a":3,"t":0,"ar":4}
  Il Padrino Edizione Limitata Rosso   Negroamaro/Primitivo           {"b":4,"a":3,"t":3,"ar":3}
  Pumo Primitivo di Manduria           Primitivo                      {"b":5,"a":2,"t":3,"ar":3}
  Manzanos Crianza                     Tempranillo/Graciano/Garnacha  {"b":4,"a":3,"t":3,"ar":3}
  Chianti Classico                     Sangiovese/Canaiolo Nero       {"b":3,"a":4,"t":3,"ar":3}
  Bourbon Cabernet Sauvignon           Cabernet Sauvignon             {"b":5,"a":3,"t":4,"ar":3}
  Uno Malbec                           Malbec                         {"b":4,"a":3,"t":4,"ar":3}
  Toscana Rosso                        Sangiovese/Merlot/Syrah/Cabernet Sauvignon {"b":4,"a":3,"t":3,"ar":3}
```
