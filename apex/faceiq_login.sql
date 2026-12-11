-- FaceIQ face login for an Oracle APEX app.
-- Run in SQL Workshop > SQL Scripts, in the app's PARSING SCHEMA (the schema the APEX app uses).
-- Before running: replace PASTE_SECRET_HERE with the secret from FaceIQ > Settings > Show secret.
-- Needs:  grant execute on sys.dbms_crypto to <PARSING_SCHEMA>;   (run once by the DBA / ADMIN)

create table faceiq_login_used (           -- each one-time pass works only once
  nonce   varchar2(40) primary key,
  used_at date default sysdate not null
);

create or replace package faceiq_login as
  -- username inside a FaceIQ pass (used by the login page process)
  function user_of (p_token in varchar2) return varchar2;
  -- Authentication function: a FaceIQ pass OR the normal APEX account password
  function authenticate (p_username in varchar2, p_password in varchar2) return boolean;
end faceiq_login;
/

create or replace package body faceiq_login as
  c_secret  constant varchar2(200) := 'PASTE_SECRET_HERE';
  c_max_age constant number := 90;          -- seconds a pass stays valid

  function part (p_token in varchar2, p_n in pls_integer) return varchar2 is
  begin
    return regexp_substr(p_token, '[^.]+', 1, p_n);
  end;

  function user_of (p_token in varchar2) return varchar2 is
  begin
    if p_token is null or p_token not like 'fiq.%' then return null; end if;
    return utl_raw.cast_to_varchar2(hextoraw(part(p_token, 2)));
  exception when others then
    return null;
  end;

  function face_ok (p_username in varchar2, p_token in varchar2) return boolean is
    l_body varchar2(1000);
    l_sig  varchar2(200);
    l_now  number := round((cast(sys_extract_utc(systimestamp) as date) - date '1970-01-01') * 86400);
    l_age  number;
    l_nonce varchar2(40);
    l_n     number;
  begin
    if c_secret = 'PASTE_SECRET_HERE' or regexp_count(p_token, '\.') <> 4 then return false; end if;
    l_body := part(p_token, 1) || '.' || part(p_token, 2) || '.' || part(p_token, 3) || '.' || part(p_token, 4);
    l_sig  := lower(rawtohex(dbms_crypto.mac(utl_raw.cast_to_raw(l_body), dbms_crypto.hmac_sh256, utl_raw.cast_to_raw(c_secret))));
    if l_sig <> part(p_token, 5) then return false; end if;                       -- not made by FaceIQ
    l_age := l_now - to_number(part(p_token, 3));
    if l_age > c_max_age or l_age < -60 then return false; end if;                -- too old
    if upper(user_of(p_token)) <> upper(p_username) then return false; end if;
    select count(*) into l_n from apex_workspace_apex_users                           -- the APEX account exists and is not locked
     where user_name = upper(p_username) and nvl(account_locked, 'No') <> 'Yes';
    if l_n = 0 then return false; end if;
    l_nonce := part(p_token, 4);                                                   -- (part() cannot be used inside SQL)
    insert into faceiq_login_used (nonce) values (l_nonce);                        -- used before -> error below
    delete from faceiq_login_used where used_at < sysdate - 1;
    return true;
  exception when others then                                                     -- used twice, unknown user, bad pass
    return false;
  end;

  function authenticate (p_username in varchar2, p_password in varchar2) return boolean is
  begin
    if p_password like 'fiq.%' then
      return face_ok(p_username, p_password);
    end if;
    return apex_util.is_login_password_valid(p_username => p_username, p_password => p_password);
  end;
end faceiq_login;
/
