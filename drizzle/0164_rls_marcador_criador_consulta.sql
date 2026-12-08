-- Plano 26 (RE-D37, R-500): marcador de quem criou a consulta. `appointments.criado_por_recepcao` é `true` (consulta marcada
-- pela sessão `recepcao`) ou nulo (qualquer outra origem); o CHECK da 0163 não deixa `false`. Gravado pelo banco, a partir do
-- papel da sessão, para não depender do código da aplicação. Os lembretes, a página do link e o portal não levam a sala da
-- consulta marcada (o e-mail que a recepção digitou não foi conferido pela nutricionista).
-- Dispara depois de appointments_da_recepcao e appointments_link_da_sala (ordem alfabética): a lista branca da recepção
-- (to_jsonb sem nulos) ainda vê a coluna nula no INSERT, por isso ela não tem DEFAULT e esta função não refaz a da 0139.
-- INSERT: `true` só na sessão `recepcao`; qualquer outro papel grava nulo (a nutricionista nunca nasce marcada).
-- UPDATE: nunca vira `true` (só a recepção marca, e só ao criar); a recepção não muda o marcador (appointments_da_recepcao
-- já recusa, aqui é a segunda trava); a sessão `nutri` e o contexto vazio podem limpá-lo (nulo), e o worker não o muda.
CREATE OR REPLACE FUNCTION app_appointments_marcador_criador() RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    NEW.criado_por_recepcao := CASE WHEN public.app_current_role() IS NOT DISTINCT FROM 'recepcao' THEN true END;
    RETURN NEW;
  END IF;
  IF public.app_current_role() IS NOT DISTINCT FROM 'recepcao' OR public.app_current_role() IS NOT DISTINCT FROM 'worker' THEN
    NEW.criado_por_recepcao := OLD.criado_por_recepcao;
  ELSIF NEW.criado_por_recepcao IS NOT NULL THEN
    NEW.criado_por_recepcao := OLD.criado_por_recepcao;
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
-- função de gatilho: ninguém a chama direto
REVOKE ALL ON FUNCTION app_appointments_marcador_criador() FROM PUBLIC;
--> statement-breakpoint
CREATE TRIGGER appointments_marcador_criador BEFORE INSERT OR UPDATE ON appointments FOR EACH ROW EXECUTE FUNCTION app_appointments_marcador_criador();
