// Modèle du formulaire DIPE (par IEF et par année). À garder synchronisé avec public/tableau-de-bord.html.
export const KEYS = ["st_pub", "st_com", "st_pri", "tp_em", "tp_ctp", "tp_cpe", "tc_cp", "tc_ctp", "tv_em", "tv_autre", "ec_total", "ec_cpe", "sal_bon", "sal_mauv", "bib_bon", "bib_mauv", "toi_g", "toi_f", "bur_bon", "bur_mauv", "cui_bon", "cui_mauv", "toa_h", "toa_f", "mur", "rampe_cl", "rampe_hyg", "cantine", "eau", "elec", "internet", "ed_h_pub", "ed_h_com", "ed_h_pri", "ed_f_pub", "ed_f_com", "ed_f_pri", "lg_h_fr", "lg_h_en", "lg_h_ar", "lg_f_fr", "lg_f_en", "lg_f_ar", "pn_fc", "pn_gar", "pn_ts", "pn_cui", "pn_pl", "pn_ch", "eg_g", "eg_g_h", "eg_f", "eg_f_h", "es_pub_g", "es_pub_f", "es_com_g", "es_com_f", "es_pri_g", "es_pri_f", "sec_p_g", "sec_p_f", "sec_m_g", "sec_m_f", "sec_gr_g", "sec_gr_f", "gd", "rc", "fo_h_pub", "fo_h_com", "fo_h_pri", "fo_f_pub", "fo_f_com", "fo_f_pri", "co_g_comp", "co_g_reu", "co_f_comp", "co_f_reu", "ma_g_comp", "ma_g_reu", "ma_f_comp", "ma_f_reu", "sv_vis", "sv_bul", "sv_cap", "fc_h_pub", "fc_h_pri", "fc_h_com", "fc_f_pub", "fc_f_pri", "fc_f_com", "cge_pub", "cge_fonc"];
export function dipeCheck(d){var e=[],s=function(){var t=0;for(var i=0;i<arguments.length;i++)t+=d[arguments[i]]||0;return t};
if(s("tp_em","tp_ctp","tp_cpe")!==s("st_pub"))e.push("Structures publiques : le détail par type (EM + CTP + CPE) doit égaler le total par statut.");
if(s("tc_cp","tc_ctp")!==s("st_com"))e.push("Structures communautaires : le détail par type doit égaler le total par statut.");
if(s("tv_em","tv_autre")!==s("st_pri"))e.push("Structures privées : le détail par type doit égaler le total par statut.");
if(s("ec_cpe")>s("ec_total"))e.push("Les écoles abritant une CPE ne peuvent pas dépasser le nombre total d’écoles élémentaires.");
if(s("eg_g_h")>s("eg_g"))e.push("Garçons handicapés supérieurs à l’effectif des garçons.");
if(s("eg_f_h")>s("eg_f"))e.push("Filles handicapées supérieures à l’effectif des filles.");
if(s("es_pub_g","es_com_g","es_pri_g")!==s("eg_g"))e.push("Effectifs par statut (garçons) différents de l’effectif global des garçons.");
if(s("es_pub_f","es_com_f","es_pri_f")!==s("eg_f"))e.push("Effectifs par statut (filles) différents de l’effectif global des filles.");
if(s("sec_p_g","sec_m_g","sec_gr_g")!==s("eg_g"))e.push("Effectifs par section (garçons) différents de l’effectif global des garçons.");
if(s("sec_p_f","sec_m_f","sec_gr_f")!==s("eg_f"))e.push("Effectifs par section (filles) différents de l’effectif global des filles.");
[["co_g","communication, garçons"],["co_f","communication, filles"],["ma_g","mathématiques, garçons"],["ma_f","mathématiques, filles"]].forEach(function(p){if(s(p[0]+"_reu")>s(p[0]+"_comp"))e.push("Maîtrise des compétences ("+p[1]+") : plus de réussites que de composants.")});
if(s("cge_fonc")>s("cge_pub"))e.push("CGE fonctionnels supérieurs au nombre de structures publiques.");
return e}
