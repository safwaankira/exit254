extern crate std;
use crate::{testdata as d, Error, Proof, QuietLimit, QuietLimitClient, VerifyingKey};
use soroban_sdk::{
    testutils::Address as _,
    token::{StellarAssetClient, TokenClient},
    vec, Address, Bytes, BytesN, Env, String, U256,
};

fn u(env: &Env, b: &[u8; 32]) -> U256 {
    U256::from_be_bytes(env, &Bytes::from_array(env, b))
}

struct World {
    env: Env,
    app: QuietLimitClient<'static>,
    token: TokenClient<'static>,
    payee: Address,
}

fn vk(env: &Env) -> VerifyingKey {
    let mut ic = vec![env];
    for p in d::IC.iter() {
        ic.push_back(BytesN::from_array(env, p));
    }
    VerifyingKey {
        alpha: BytesN::from_array(env, &d::ALPHA),
        beta: BytesN::from_array(env, &d::BETA),
        gamma: BytesN::from_array(env, &d::GAMMA),
        delta: BytesN::from_array(env, &d::DELTA),
        ic,
    }
}

fn proof(env: &Env, p: &d::P) -> Proof {
    Proof {
        a: BytesN::from_array(env, &p.a),
        b: BytesN::from_array(env, &p.b),
        c: BytesN::from_array(env, &p.c),
    }
}

fn world() -> World {
    let env = Env::default();
    env.mock_all_auths();
    let owner = Address::generate(&env);
    let sac = env.register_stellar_asset_contract_v2(owner.clone());
    let id = env.register(QuietLimit, (owner.clone(), sac.address(), vk(&env)));
    StellarAssetClient::new(&env, &sac.address()).mint(&id, &1_000_000);
    let payee = Address::from_string(&String::from_str(&env, d::PAYEE));
    let app = QuietLimitClient::new(&env, &id);
    let token = TokenClient::new(&env, &sac.address());
    app.allow(&u(&env, &d::COMMITMENT));
    World { env, app, token, payee }
}

#[test]
fn pays_twice_and_keeps_a_running_total() {
    let w = world();
    let c = u(&w.env, &d::COMMITMENT);
    w.app.pay(&c, &w.payee, &d::FIRST, &proof(&w.env, &d::PROOF_FIRST));
    w.app.pay(&c, &w.payee, &d::SECOND, &proof(&w.env, &d::PROOF_SECOND));
    assert_eq!(w.token.balance(&w.payee), d::FIRST + d::SECOND);
    assert_eq!(w.app.spent(&c), d::LIMIT as i128, "the two payments use the limit up exactly");
}

#[test]
fn a_proof_works_once_and_only_in_order() {
    let w = world();
    let c = u(&w.env, &d::COMMITMENT);
    let bad = Err(Ok(Error::BadProof));
    assert_eq!(w.app.try_pay(&c, &w.payee, &d::SECOND, &proof(&w.env, &d::PROOF_SECOND)), bad);
    w.app.pay(&c, &w.payee, &d::FIRST, &proof(&w.env, &d::PROOF_FIRST));
    assert_eq!(w.app.try_pay(&c, &w.payee, &d::FIRST, &proof(&w.env, &d::PROOF_FIRST)), bad);
    assert_eq!(w.token.balance(&w.payee), d::FIRST);
}

#[test]
fn a_proof_cannot_be_reused_for_more_money_or_another_payee() {
    let w = world();
    let c = u(&w.env, &d::COMMITMENT);
    let p = proof(&w.env, &d::PROOF_FIRST);
    let bad = Err(Ok(Error::BadProof));
    assert_eq!(w.app.try_pay(&c, &w.payee, &(d::FIRST + 1), &p), bad);
    let thief = Address::generate(&w.env);
    assert_eq!(w.app.try_pay(&c, &thief, &d::FIRST, &p), bad);
    assert_eq!(w.token.balance(&thief), 0);
}

#[test]
fn revoking_stops_payments_and_allowing_again_does_not_reset_the_total() {
    let w = world();
    let c = u(&w.env, &d::COMMITMENT);
    w.app.pay(&c, &w.payee, &d::FIRST, &proof(&w.env, &d::PROOF_FIRST));
    w.app.revoke(&c);
    let second = proof(&w.env, &d::PROOF_SECOND);
    assert_eq!(w.app.try_pay(&c, &w.payee, &d::SECOND, &second), Err(Ok(Error::UnknownLimit)));
    w.app.allow(&c);
    assert_eq!(w.app.spent(&c), d::FIRST);
    let first = proof(&w.env, &d::PROOF_FIRST);
    assert_eq!(w.app.try_pay(&c, &w.payee, &d::FIRST, &first), Err(Ok(Error::BadProof)));
}

#[test]
fn zero_and_negative_amounts_are_refused() {
    let w = world();
    let c = u(&w.env, &d::COMMITMENT);
    for amount in [0, -5] {
        let r = w.app.try_pay(&c, &w.payee, &amount, &proof(&w.env, &d::PROOF_FIRST));
        assert_eq!(r, Err(Ok(Error::BadAmount)));
    }
}

#[test]
fn a_commitment_outside_the_field_is_refused() {
    let w = world();
    let r = w.app.try_allow(&u(&w.env, &[0xff; 32]));
    assert_eq!(r, Err(Ok(Error::BadCommitment)));
}

/// The on-chain hash and the circuit's hash must agree, or nothing above means anything.
#[test]
fn the_contract_and_the_circuit_hash_the_same_way() {
    let w = world();
    let c = u(&w.env, &d::COMMITMENT);
    let salt = u(&w.env, &d::SALT);
    assert!(w.app.audit(&c, &w.payee, &d::LIMIT, &salt));
    assert!(!w.app.audit(&c, &w.payee, &(d::LIMIT + 1), &salt));
}
