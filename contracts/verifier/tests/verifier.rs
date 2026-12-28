use exit254_verifier::{Error, Proof, Verifier, VerifierClient, VerifyingKey};
use soroban_sdk::{
    crypto::bls12_381::{Bls12381G1Affine as G1, Bls12381G2Affine as G2},
    Bytes, BytesN, Env, Symbol, Vec as SVec, U256,
};

fn unhex(s: &str) -> Vec<u8> {
    (0..s.len()).step_by(2).map(|i| u8::from_str_radix(&s[i..i + 2], 16).unwrap()).collect()
}
fn g1(e: &Env, s: &str) -> G1 {
    G1::from_bytes(BytesN::from_array(e, &unhex(s).try_into().unwrap()))
}
fn g2(e: &Env, s: &str) -> G2 {
    G2::from_bytes(BytesN::from_array(e, &unhex(s).try_into().unwrap()))
}
fn num(e: &Env, s: &str) -> U256 {
    U256::from_be_bytes(e, &Bytes::from_slice(e, &unhex(s)))
}
fn list(e: &Env, s: &str) -> SVec<U256> {
    SVec::from_iter(e, s.split(',').map(|x| num(e, x)))
}

fn setup(e: &Env) -> (VerifierClient<'static>, Proof, SVec<U256>) {
    let l: Vec<&str> = include_str!("proof.txt").lines().collect();
    let vk = VerifyingKey {
        alpha: g1(e, l[0]),
        beta: g2(e, l[1]),
        gamma: g2(e, l[2]),
        delta: g2(e, l[3]),
        ic: SVec::from_iter(e, l[4].split(',').map(|x| g1(e, x))),
    };
    let id = e.register(Verifier, (vk,));
    let proof = Proof { a: g1(e, l[5]), b: g2(e, l[6]), c: g1(e, l[7]) };
    (VerifierClient::new(e, &id), proof, list(e, l[8]))
}

#[test]
fn accepts_a_real_proof_and_rejects_every_changed_signal() {
    let e = Env::default();
    let (v, proof, signals) = setup(&e);
    assert!(v.verify(&proof, &signals));
    for i in 0..signals.len() {
        let mut s = signals.clone();
        s.set(i, s.get(i).unwrap().add(&U256::from_u32(&e, 1)));
        assert!(!v.verify(&proof, &s), "signal {i} is not bound");
    }
}

#[test]
fn a_signal_plus_the_field_size_is_refused() {
    // The host would reduce it back to the same number, so a "new" nullifier would pass twice.
    let e = Env::default();
    let (v, proof, mut s) = setup(&e);
    let r = num(&e, "73eda753299d7d483339d80809a1d80553bda402fffe5bfeffffffff00000001");
    s.set(3, s.get(3).unwrap().add(&r));
    assert_eq!(v.try_verify(&proof, &s), Err(Ok(Error::SignalTooLarge)));
}

#[test]
fn wrong_number_of_signals_is_refused() {
    let e = Env::default();
    let (v, proof, mut s) = setup(&e);
    s.pop_back();
    assert_eq!(v.try_verify(&proof, &s), Err(Ok(Error::WrongSignalCount)));
}

#[test]
fn swapped_proof_points_are_refused() {
    let e = Env::default();
    let (v, p, s) = setup(&e);
    assert!(!v.verify(&Proof { a: p.c, b: p.b, c: p.a }, &s));
}

#[test]
fn a_point_off_the_curve_is_refused() {
    let e = Env::default();
    let (v, mut p, s) = setup(&e);
    let mut b = p.a.to_array();
    b[95] ^= 1;
    p.a = G1::from_array(&e, &b);
    assert!(v.try_verify(&p, &s).is_err());
}

/// The constants Exit254 puts in circuits, run through Stellar's own hash function.
#[test]
fn stellar_hashes_like_the_circuit_for_1_to_16_inputs() {
    let e = Env::default();
    let mut checked = 0;
    for l in include_str!("poseidon.txt").lines() {
        let f: Vec<&str> = l.split(' ').collect();
        let t: u32 = f[0].parse().unwrap();
        let rows = |s: SVec<U256>| SVec::from_iter(&e, (0..s.len() / t).map(|i| s.slice(i * t..(i + 1) * t)));
        let mut state = list(&e, f[3]);
        state.push_front(U256::from_u32(&e, 0));
        e.cost_estimate().budget().reset_unlimited();
        let out = e.crypto_hazmat().poseidon_permutation(
            &state,
            Symbol::new(&e, "BLS12_381"),
            t,
            5,
            f[1].parse().unwrap(),
            f[2].parse().unwrap(),
            &rows(list(&e, f[4])),
            &rows(list(&e, f[5])),
        );
        assert_eq!(out.get(0).unwrap(), num(&e, f[6]), "{} inputs", t - 1);
        checked += 1;
    }
    assert_eq!(checked, 16);
}

/// The Poseidon2 that moved Noir apps use (noir/exit254_poseidon2) gives the same hash as Stellar's own.
/// The numbers come from src/poseidon2.js, which reads the constants out of the Noir file.
#[test]
fn stellar_and_the_moved_noir_apps_share_one_poseidon2() {
    use soroban_poseidon::poseidon2_hash;
    use soroban_sdk::crypto::bls12_381::Bls12381Fr;
    let e = Env::default();
    e.cost_estimate().budget().reset_unlimited();
    for line in include_str!("poseidon2.txt").lines() {
        let (inputs, want) = line.split_once(' ').unwrap();
        assert_eq!(poseidon2_hash::<4, Bls12381Fr>(&e, &list(&e, inputs)), num(&e, want));
    }
}
